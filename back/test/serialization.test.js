import test from 'node:test';
import assert from 'node:assert/strict';
import { legacy } from '../src/db/serialize.js';

test('legacy serializer preserves id and adds _id recursively for PostgreSQL relations', () => {
  const value = legacy({
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Order',
    member: { id: '22222222-2222-4222-8222-222222222222', name: 'Member' },
    items: [{ id: '33333333-3333-4333-8333-333333333333', food: { id: '44444444-4444-4444-8444-444444444444', name: 'Tea' } }]
  });
  assert.equal(value._id, value.id);
  assert.equal(value.member._id, value.member.id);
  assert.equal(value.items[0]._id, value.items[0].id);
  assert.equal(value.items[0].food._id, value.items[0].food.id);
});

test('serializer keeps ordinary numeric API values unchanged', () => {
  const value = legacy({ id: '1', total: 125.5, nested: { price: 10 } });
  assert.equal(value.total, 125.5);
  assert.equal(value.nested.price, 10);
});
