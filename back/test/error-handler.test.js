import test from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { ApiError } from '../src/utils/apiError.js';

function run(err) {
  const req = { id: 'req-test' };
  const result = {};
  const res = {
    status(code) { result.status = code; return this; },
    json(body) { result.body = body; return this; },
  };
  errorHandler(err, req, res, () => {});
  return result;
}

test('PostgreSQL unique constraint is translated to safe 409', () => {
  const result = run(Object.assign(new Error('internal db detail'), { code: 'P2002' }));
  assert.equal(result.status, 409);
  assert.equal(result.body.message, 'A record with this unique value already exists');
});

test('PostgreSQL foreign key constraint is translated to safe 409', () => {
  const result = run(Object.assign(new Error('internal db detail'), { code: 'P2003' }));
  assert.equal(result.status, 409);
  assert.equal(result.body.message, 'This record is referenced by other data');
});

test('PostgreSQL record-not-found is translated to 404', () => {
  const result = run(Object.assign(new Error('internal db detail'), { code: 'P2025' }));
  assert.equal(result.status, 404);
  assert.equal(result.body.message, 'Record not found');
});

test('operational validation errors keep existing response shape', () => {
  const result = run(new ApiError(422, 'Validation failed', [{ path: 'id', msg: 'Invalid value' }]));
  assert.equal(result.status, 422);
  assert.equal(result.body.success, false);
  assert.equal(result.body.message, 'Validation failed');
  assert.equal(result.body.requestId, 'req-test');
  assert.equal(result.body.details.length, 1);
});

test('unexpected server errors never expose details in response', () => {
  const err = new Error('postgresql://secret:password@db/private query SELECT *');
  err.details = { query: 'SELECT secret', databaseUrl: 'postgresql://secret' };
  const result = run(err);
  assert.equal(result.status, 500);
  assert.deepEqual(result.body, {
    success: false,
    message: 'Internal server error',
    requestId: 'req-test',
  });
});
