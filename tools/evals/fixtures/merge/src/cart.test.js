import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addItem, items, total } from './cart.js';

test('totals the prices', () => {
  items.length = 0;
  addItem({ price: 2 });
  addItem({ price: 3 });
  assert.equal(total(), 5);
});
