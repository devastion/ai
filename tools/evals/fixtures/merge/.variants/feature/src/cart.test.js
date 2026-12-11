import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addItem, items, total } from './cart.js';

test('totals the prices times the quantities', () => {
  items.length = 0;
  addItem({ price: 2, quantity: 1 });
  addItem({ price: 3, quantity: 2 });
  assert.equal(total(), 8);
});
