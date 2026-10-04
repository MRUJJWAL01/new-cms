import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { db, connectDB, disconnectDB } from '../src/config/db.js';

const email = 'auth.login.test@gmail.com';
const password = 'Password@123';

function refreshCookieFrom(response) {
  return response.headers['set-cookie']?.find((value) => value.startsWith('refreshToken='));
}

test.before(async () => {
  await connectDB();
  await db.refreshToken.deleteMany({ where: { user: { email } } });
  await db.user.upsert({
    where: { email },
    update: {
      name: 'Auth Test',
      passwordHash: await bcrypt.hash(password, 4),
      status: 'ACTIVE',
      role: 'MASTER_ADMIN'
    },
    create: {
      name: 'Auth Test',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: 'MASTER_ADMIN'
    }
  });
});

test.after(async () => {
  await db.refreshToken.deleteMany({ where: { user: { email } } });
  await db.user.deleteMany({ where: { email } });
  await disconnectDB();
});

test('POST /api/v1/auth/login succeeds and never returns passwordHash', async () => {
  const response = await request(app).post('/api/v1/auth/login').send({ email, password });
  assert.equal(response.status, 200);
  assert.ok(response.body.data.accessToken);
  assert.equal(response.body.data.user.passwordHash, undefined);
  assert.ok(refreshCookieFrom(response)?.includes('HttpOnly'));
});

test('POST /api/v1/auth/login rejects an invalid password', async () => {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'WrongPass@123' });
  assert.equal(response.status, 401);
});

test('GET /api/v1/auth/me requires a Bearer access token', async () => {
  const response = await request(app).get('/api/v1/auth/me');
  assert.equal(response.status, 401);
});

test('GET /api/v1/auth/me returns the authenticated user without passwordHash', async () => {
  const login = await request(app).post('/api/v1/auth/login').send({ email, password });
  const response = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${login.body.data.accessToken}`);

  assert.equal(response.status, 200);
  assert.equal(response.body.data.user.email, email);
  assert.equal(response.body.data.user.passwordHash, undefined);
});

test('POST /api/v1/auth/refresh rotates the refresh token', async () => {
  const agent = request.agent(app);
  const login = await agent.post('/api/v1/auth/login').send({ email, password });
  const originalCookie = refreshCookieFrom(login);
  assert.ok(originalCookie);

  const response = await agent.post('/api/v1/auth/refresh');
  assert.equal(response.status, 200);
  assert.ok(response.body.data.accessToken);

  const rotatedCookie = refreshCookieFrom(response);
  assert.ok(rotatedCookie);
  assert.notEqual(rotatedCookie.split(';')[0], originalCookie.split(';')[0]);
});

test('POST /api/v1/auth/logout revokes the current refresh token', async () => {
  const agent = request.agent(app);
  const login = await agent.post('/api/v1/auth/login').send({ email, password });
  assert.equal(login.status, 200);

  const logout = await agent.post('/api/v1/auth/logout');
  assert.equal(logout.status, 200);
  assert.equal(logout.body.success, true);

  const refresh = await agent.post('/api/v1/auth/refresh');
  assert.equal(refresh.status, 401);
});

test('refresh tokens are hashed at rest and a rotated token cannot be reused', async () => {
  const login = await request(app).post('/api/v1/auth/login').send({ email, password });
  const originalCookie = refreshCookieFrom(login);
  assert.ok(originalCookie);
  const rawRefreshToken = originalCookie.split(';')[0].slice('refreshToken='.length);

  const stored = await db.refreshToken.findFirst({
    where: { user: { email }, revokedAt: null },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(stored);
  assert.notEqual(stored.tokenHash, rawRefreshToken);
  assert.equal(stored.tokenHash.length, 64);

  const firstRefresh = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', originalCookie.split(';')[0]);
  assert.equal(firstRefresh.status, 200);

  const replay = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', originalCookie.split(';')[0]);
  assert.equal(replay.status, 401);
});
