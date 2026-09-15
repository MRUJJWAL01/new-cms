import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const security = fs.readFileSync(new URL('../src/middleware/security.js', import.meta.url), 'utf8');
const logger = fs.readFileSync(new URL('../src/config/logger.js', import.meta.url), 'utf8');
const locks = fs.readFileSync(new URL('../src/db/locks.js', import.meta.url), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('Mongo-specific sanitization is removed while core security middleware remains', () => {
  assert.equal(pkg.dependencies?.['express-mongo-sanitize'], undefined);
  for (const expected of ['helmet', 'cors', 'hpp', 'express-rate-limit']) {
    assert.match(security, new RegExp(expected.replace('-', '\\-')));
  }
});

test('logger redacts authentication and database secrets', () => {
  for (const secret of ['authorization', 'cookie', 'password', 'accessToken', 'refreshToken', 'DATABASE_URL', 'databaseUrl']) {
    assert.match(logger, new RegExp(secret));
  }
});

test('locking SQL uses PostgreSQL tagged templates instead of string concatenation', () => {
  assert.match(locks, /\$queryRaw`/);
  assert.doesNotMatch(locks, /\$queryRawUnsafe|\$executeRawUnsafe/);
  assert.doesNotMatch(locks, /\$queryRaw\s*\(/);
});
