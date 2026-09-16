import { money as D } from '../utils/money.js';
import { nextBusinessNumber } from '../utils/businessNumber.js';
import { db } from '../config/db.js';
import { lockOrder, lockPayment } from '../db/locks.js';
import { legacy } from '../db/serialize.js';
import { ApiError } from '../utils/apiError.js';

const inc = { order: { include: { member: { select: { id: true, name: true, email: true, mobile: true } } } } };
const out = (value) => legacy(value, { order: 'order' });
const PAYMENT_STATUSES = ['PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'];

function orderPaymentStatus(status) {
  if (status === 'SUCCESS') return 'PAID';
  if (status === 'REFUNDED') return 'REFUNDED';
  if (status === 'PENDING') return 'PENDING';
  return 'UNPAID';
}

export async function list(req, res) {
  const where = {
    order: { canteenId: req.canteenId },
    ...(req.query.status && { status: req.query.status }),
    ...(req.query.method && { method: req.query.method }),
    ...(req.query.order && { orderId: req.query.order })
  };
  const payments = await db.payment.findMany({ where, include: inc, orderBy: { createdAt: 'desc' } });
  res.json({ success: true, data: { payments: payments.map(out) } });
}

export async function getOne(req, res) {
  const payment = await db.payment.findUnique({ where: { id: req.params.id, order: { canteenId: req.canteenId } }, include: inc });
  if (!payment) throw new ApiError(404, 'Payment not found');
  if (req.user.role === 'MEMBER' && payment.order.memberId !== req.user.id) throw new ApiError(403, 'Access denied');
  res.json({ success: true, data: { payment: out(payment) } });
}

export async function create(req, res) {
  const { order: orderId, method, transactionId, notes } = req.body;
  const status = req.body.status || 'SUCCESS';

  const payment = await db.$transaction(async (tx) => {
    // Serialize payment creation per order so two requests cannot both pass the
    // duplicate-payment check. The Payment.orderId unique constraint remains
    // the final database authority as a second line of defence.
    await lockOrder(tx, orderId);
    const order = await tx.order.findFirst({ where: { id: orderId, canteenId: req.canteenId } });
    if (!order) throw new ApiError(404, 'Order not found');

    const existing = await tx.payment.findUnique({ where: { orderId } });
    if (existing) throw new ApiError(409, 'Payment already exists for this order');

    // The client may send amount for compatibility, but the persisted amount
    // is always the authoritative Order.total from PostgreSQL.
    if (!D(req.body.amount).equals(order.total)) throw new ApiError(400, 'Payment amount must equal order total');

    const paymentNo = await nextBusinessNumber(tx, 'payment');
    const now = new Date();

    const created = await tx.payment.create({
      data: {
        paymentNo,
        orderId,
        amount: order.total,
        method,
        status,
        transactionId: transactionId || null,
        notes: notes || null,
        paidAt: status === 'SUCCESS' ? now : null,
        createdById: req.user.id
      }
    });

    await tx.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: orderPaymentStatus(status),
        ...(status === 'SUCCESS' && { paidAt: now })
      }
    });

    return created;
  });

  res.status(201).json({ success: true, message: 'Payment recorded', data: { payment: out(payment) } });
}

export async function updateStatus(req, res) {
  const { status } = req.body;
  if (!PAYMENT_STATUSES.includes(status)) throw new ApiError(400, 'Invalid payment status');

  const payment = await db.$transaction(async (tx) => {
    await lockPayment(tx, req.params.id);
    const existing = await tx.payment.findFirst({ where: { id: req.params.id, order: { canteenId: req.canteenId } } });
    if (!existing) throw new ApiError(404, 'Payment not found');

    // Lock the related Order before synchronizing its payment state. This keeps
    // Payment + Order changes atomic even when another workflow touches Order.
    await lockOrder(tx, existing.orderId);
    const order = await tx.order.findUnique({ where: { id: existing.orderId } });
    if (!order) throw new ApiError(404, 'Order not found');
    if (!D(existing.amount).equals(order.total)) throw new ApiError(409, 'Stored payment amount does not match order total');

    const now = new Date();
    const updated = await tx.payment.update({
      where: { id: existing.id },
      data: {
        status,
        ...(status === 'SUCCESS' && !existing.paidAt && { paidAt: now })
      }
    });

    await tx.order.update({
      where: { id: existing.orderId },
      data: {
        paymentStatus: orderPaymentStatus(status),
        ...(status === 'SUCCESS' && { paidAt: order.paidAt || now })
      }
    });

    return updated;
  });

  res.json({ success: true, message: 'Payment status updated', data: { payment: out(payment) } });
}
