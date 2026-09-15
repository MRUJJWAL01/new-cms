import test from 'node:test';
import assert from 'node:assert/strict';
import { nextBusinessNumber } from '../src/utils/businessNumber.js';

function txReturning(n) {
  return { $queryRaw: async () => [{ n: BigInt(n) }] };
}

test('business number uses stable human-readable prefixes and database sequence', async () => {
  const now = new Date('2026-09-15T10:00:00.000Z');
  assert.equal(await nextBusinessNumber(txReturning(1201), 'order', now), 'ORD-20260915-1201');
  assert.equal(await nextBusinessNumber(txReturning(1202), 'payment', now), 'PAY-20260915-1202');
  assert.equal(await nextBusinessNumber(txReturning(1203), 'invoice', now), 'INV-20260915-1203');
  assert.equal(await nextBusinessNumber(txReturning(1204), 'purchase', now), 'PUR-20260915-1204');
  assert.equal(await nextBusinessNumber(txReturning(1205), 'production', now), 'PRD-20260915-1205');
});

test('unknown business number type is rejected', async () => {
  await assert.rejects(() => nextBusinessNumber(txReturning(1), 'unknown'), /Unsupported business number type/);
});
