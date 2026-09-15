import { nextBusinessNumber } from '../utils/businessNumber.js';
/**
 * Creates an invoice only from data already persisted on the Order/OrderItem rows.
 * The database sequence is the concurrency-safe source for human-readable numbers.
 */
export async function createInvoiceFromOrder(tx, { orderId, createdById = null }) {
  const existing = await tx.invoice.findUnique({ where: { orderId }, include: { items: true } });
  if (existing) return existing;

  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) throw new Error('Cannot issue invoice for missing order');

  const invoiceNo = await nextBusinessNumber(tx, 'invoice');

  return tx.invoice.create({
    data: {
      invoiceNo,
      orderId: order.id,
      memberId: order.memberId,
      subtotal: order.subtotal,
      tax: order.tax,
      discount: order.discount,
      total: order.total,
      createdById,
      items: {
        create: order.items.map((item) => ({
          foodId: item.foodId,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          total: item.total,
        })),
      },
    },
    include: { items: true },
  });
}
