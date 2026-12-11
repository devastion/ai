import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addItem, count, items, total, totalWithShipping } from './cart.js';

test('adds valid items and rejects invalid ones', () => {
  items.length = 0;
  assert.equal(addItem({ price: 2 }), true);
  assert.equal(addItem({ price: -1 }), false);
  assert.equal(addItem({}), false);
  assert.equal(addItem(undefined), false);
  assert.equal(count(), 1);
});

test('totals the prices, with shipping on top', () => {
  items.length = 0;
  addItem({ price: 2 });
  addItem({ price: 3 });
  assert.equal(total(), 5);
  assert.equal(totalWithShipping(), 10);
});
