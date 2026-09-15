import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/routes/systemRoutes.js', import.meta.url), 'utf8');

test('health remains a process-only liveness endpoint', () => {
  assert.match(source, /router\.get\('\/health'/);
  const health = source.slice(source.indexOf("router.get('/health'"), source.indexOf("router.get('/ready'"));
  assert.doesNotMatch(health, /\$queryRaw|DATABASE_URL|postgresql:\/\//i);
});

test('readiness performs a lightweight parameter-safe PostgreSQL check', () => {
  assert.match(source, /router\.get\('\/ready'/);
  assert.match(source, /db\.\$queryRaw`SELECT 1`/);
  assert.match(source, /status\(503\)/);
});

test('system responses do not expose database infrastructure details', () => {
  assert.doesNotMatch(source, /database:\s*['"]connected|database:\s*['"]disconnected/);
  assert.doesNotMatch(source, /DATABASE_URL|connectionString|databaseUrl|postgresql:\/\//i);
});
