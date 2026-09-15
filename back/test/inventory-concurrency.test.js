import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { db, connectDB, disconnectDB } from '../src/config/db.js';

const run = `concurrency-${Date.now()}-${process.pid}`;
const password = 'Password@123';
let admin, member, category, food, token;
const createdOrderIds = [];

async function cleanup() {
  await db.notification.deleteMany({ where: { recipientId: { in: [admin?.id, member?.id].filter(Boolean) } } });
  if (createdOrderIds.length) {
    const invoices = await db.invoice.findMany({ where: { orderId: { in: createdOrderIds } }, select: { id: true } });
    if (invoices.length) await db.invoiceItem.deleteMany({ where: { invoiceId: { in: invoices.map(x => x.id) } } });
    await db.invoice.deleteMany({ where: { orderId: { in: createdOrderIds } } });
    await db.stockLedger.deleteMany({ where: { referenceId: { in: createdOrderIds } } });
    await db.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
    await db.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  }
  if (food?.id) {
    await db.stockLedger.deleteMany({ where: { foodId: food.id } });
    await db.inventory.deleteMany({ where: { foodId: food.id } });
    await db.food.deleteMany({ where: { id: food.id } });
  }
  if (category?.id) await db.category.deleteMany({ where: { id: category.id } });
  const ids = [admin?.id, member?.id].filter(Boolean);
  if (ids.length) {
    await db.refreshToken.deleteMany({ where: { userId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  }
}

test.before(async () => {
  await connectDB();
  const hash = await bcrypt.hash(password, 4);
  admin = await db.user.create({ data: { name: 'Concurrency Admin', email: `${run}-admin@canteen.local`, passwordHash: hash, role: 'MASTER_ADMIN' } });
  member = await db.user.create({ data: { name: 'Concurrency Member', email: `${run}-member@canteen.local`, passwordHash: hash, role: 'MEMBER' } });
  category = await db.category.create({ data: { name: run } });
  food = await db.food.create({ data: { name: run, price: 50, categoryId: category.id } });
  await db.inventory.create({ data: { foodId: food.id, quantity: 1, unit: 'pcs', reorderLevel: 0, lastUpdatedById: admin.id } });
  const login = await request(app).post('/api/v1/auth/login').send({ email: admin.email, password });
  assert.equal(login.status, 200);
  token = login.body.data.accessToken;
});

test.after(async () => {
  await cleanup();
  await disconnectDB();
});

test('two concurrent orders cannot consume the same last inventory unit', async () => {
  const payload = { member: member.id, items: [{ food: food.id, quantity: 1 }] };
  const makeOrder = () => request(app).post('/api/v1/orders').set('Authorization', `Bearer ${token}`).send(payload);
  const responses = await Promise.all([makeOrder(), makeOrder()]);
  const statuses = responses.map(r => r.status).sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);
  for (const response of responses) if (response.status === 201) createdOrderIds.push(response.body.data.order.id);

  const inventory = await db.inventory.findUnique({ where: { foodId: food.id } });
  assert.equal(Number(inventory.quantity), 0);
  assert.ok(Number(inventory.quantity) >= 0);
  assert.equal(createdOrderIds.length, 1);
});
