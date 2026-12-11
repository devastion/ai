import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uniqueCustomers } from './orders.js';

test('keeps the first appearance order', () => {
  const orders = [
    { customerId: 'b' },
    { customerId: 'a' },
    { customerId: 'b' },
    { customerId: 'c' },
  ];
  assert.deepEqual(uniqueCustomers(orders), ['b', 'a', 'c']);
});

test('returns an empty list for no orders', () => {
  assert.deepEqual(uniqueCustomers([]), []);
});
