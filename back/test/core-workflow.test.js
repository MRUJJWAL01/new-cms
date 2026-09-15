import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { db, connectDB, disconnectDB } from '../src/config/db.js';

const run = `${Date.now()}-${process.pid}`;
const adminEmail = `mvp-admin-${run}@canteen.local`;
const memberEmail = `mvp-member-${run}@canteen.local`;
const password = 'Password@123';
const categoryName = `MVP-${run}`;

let admin;
let member;
let token;
let category;
let food;
let order;

async function cleanup() {
  if (!admin && !member) return;
  const userIds = [admin?.id, member?.id].filter(Boolean);
  const foodIds = food?.id ? [food.id] : [];

  if (userIds.length) await db.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  if (userIds.length) await db.notification.deleteMany({ where: { recipientId: { in: userIds } } });
  if (order?.id) {
    await db.payment.deleteMany({ where: { orderId: order.id } });
    const invoices = await db.invoice.findMany({ where: { orderId: order.id }, select: { id: true } });
    if (invoices.length) await db.invoiceItem.deleteMany({ where: { invoiceId: { in: invoices.map((x) => x.id) } } });
    await db.invoice.deleteMany({ where: { orderId: order.id } });
    await db.stockLedger.deleteMany({ where: { referenceId: order.id } });
    await db.orderItem.deleteMany({ where: { orderId: order.id } });
    await db.order.deleteMany({ where: { id: order.id } });
  }
  if (foodIds.length) {
    await db.stockLedger.deleteMany({ where: { foodId: { in: foodIds } } });
    await db.inventory.deleteMany({ where: { foodId: { in: foodIds } } });
    await db.food.deleteMany({ where: { id: { in: foodIds } } });
  }
  if (category?.id) await db.category.deleteMany({ where: { id: category.id } });
  if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } });
}

async function authHeader() {
  if (token) return { Authorization: `Bearer ${token}` };
  const login = await request(app).post('/api/v1/auth/login').send({ email: adminEmail, password });
  assert.equal(login.status, 200);
  token = login.body.data.accessToken;
  return { Authorization: `Bearer ${token}` };
}

test.before(async () => {
  await connectDB();
  const passwordHash = await bcrypt.hash(password, 4);
  admin = await db.user.create({ data: { name: 'MVP Admin', email: adminEmail, passwordHash, role: 'MASTER_ADMIN', status: 'ACTIVE' } });
  member = await db.user.create({ data: { name: 'MVP Member', email: memberEmail, passwordHash, role: 'MEMBER', status: 'ACTIVE' } });
});

test.after(async () => {
  await cleanup();
  await disconnectDB();
});

test('core MVP: category + food creation, authoritative order pricing, inventory safety, payment and invoice retrieval', async () => {
  const headers = await authHeader();

  const meResponse = await request(app).get('/api/v1/auth/me').set(headers);
  assert.equal(meResponse.status, 200);
  assert.equal(meResponse.body.data.user.email, adminEmail);
  assert.equal(meResponse.body.data.user.role, 'MASTER_ADMIN');

  const membersResponse = await request(app).get('/api/v1/members').set(headers);
  assert.equal(membersResponse.status, 200);
  assert.ok(membersResponse.body.data.members.some((x) => x.id === member.id || x._id === member.id));

  const categoryResponse = await request(app).post('/api/v1/categories').set(headers).send({ name: categoryName });
  assert.equal(categoryResponse.status, 201);
  category = categoryResponse.body.data.category;

  const foodResponse = await request(app).post('/api/v1/foods').set(headers).send({
    name: `Test Food ${run}`,
    price: 125.50,
    category: category.id,
    status: 'ACTIVE'
  });
  assert.equal(foodResponse.status, 201);
  food = foodResponse.body.data.food;

  const inventorySet = await request(app).post('/api/v1/inventory/adjust').set(headers).send({
    food: food.id, quantity: 3, note: 'MVP demo initial stock'
  });
  assert.equal(inventorySet.status, 200);

  const inventoryList = await request(app).get('/api/v1/inventory').set(headers);
  assert.equal(inventoryList.status, 200);
  assert.ok(inventoryList.body.data.inventory.some((x) => x.foodId === food.id && Number(x.quantity) === 3));

  // Deliberately send a fake client price/total. The API contract ignores it
  // and computes money from Food.price stored in PostgreSQL.
  const orderResponse = await request(app).post('/api/v1/orders').set(headers).send({
    member: member.id,
    items: [{ food: food.id, quantity: 2, price: 1, total: 2 }],
    tax: 10,
    discount: 5
  });
  assert.equal(orderResponse.status, 201);
  order = orderResponse.body.data.order;
  assert.equal(order.subtotal, 251);
  assert.equal(order.tax, 10);
  assert.equal(order.discount, 5);
  assert.equal(order.total, 256);
  assert.equal(order.items[0].unitPrice, 125.5);
  assert.equal(order.items[0].total, 251);

  const inventoryAfterOrder = await db.inventory.findUnique({ where: { foodId: food.id } });
  assert.equal(Number(inventoryAfterOrder.quantity), 1);
  assert.ok(Number(inventoryAfterOrder.quantity) >= 0);

  const insufficient = await request(app).post('/api/v1/orders').set(headers).send({
    member: member.id,
    items: [{ food: food.id, quantity: 2 }]
  });
  assert.equal(insufficient.status, 409);
  const inventoryAfterReject = await db.inventory.findUnique({ where: { foodId: food.id } });
  assert.equal(Number(inventoryAfterReject.quantity), 1, 'failed order must roll back inventory changes');
  assert.ok(Number(inventoryAfterReject.quantity) >= 0);

  for (const status of ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED']) {
    const statusResponse = await request(app).patch(`/api/v1/orders/${order.id}/status`).set(headers).send({ status });
    assert.equal(statusResponse.status, 200);
    assert.equal(statusResponse.body.data.order.status, status);
  }

  const paymentResponse = await request(app).post('/api/v1/payments').set(headers).send({
    order: order.id,
    amount: 256,
    method: 'CASH',
    status: 'SUCCESS'
  });
  assert.equal(paymentResponse.status, 201);
  assert.equal(paymentResponse.body.data.payment.amount, 256);

  const paidOrder = await db.order.findUnique({ where: { id: order.id } });
  assert.equal(paidOrder.paymentStatus, 'PAID');
  assert.ok(paidOrder.paidAt);

  const duplicatePayment = await request(app).post('/api/v1/payments').set(headers).send({
    order: order.id,
    amount: 256,
    method: 'CASH',
    status: 'SUCCESS'
  });
  assert.equal(duplicatePayment.status, 409);
  assert.equal(await db.payment.count({ where: { orderId: order.id } }), 1);

  const invoiceResponse = await request(app).get(`/api/v1/invoices/order/${order.id}`).set(headers);
  assert.equal(invoiceResponse.status, 200);
  assert.equal(invoiceResponse.body.data.invoice.orderId, order.id);
  assert.equal(invoiceResponse.body.data.invoice.total, 256);
  assert.equal(invoiceResponse.body.data.invoice.items[0].unitPrice, 125.5);

  const approveResponse = await request(app).post(`/api/v1/invoices/${invoiceResponse.body.data.invoice.id}/approve`).set(headers).send({});
  assert.equal(approveResponse.status, 200);
  assert.equal(approveResponse.body.data.invoice.approvalStatus, 'APPROVED');

  const dashboardResponse = await request(app).get('/api/v1/reports/dashboard').set(headers);
  assert.equal(dashboardResponse.status, 200);
  assert.ok(dashboardResponse.body.data.summary.orders >= 1);
  assert.ok(Number(dashboardResponse.body.data.summary.revenue) >= 256);

  const salesResponse = await request(app).get('/api/v1/reports/sales').set(headers);
  assert.equal(salesResponse.status, 200);
  assert.ok(salesResponse.body.data.rows.some((row) => Number(row.revenue) >= 256));
});
