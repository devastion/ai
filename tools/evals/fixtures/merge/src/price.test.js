import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTax } from './price.js';

test('adds tax to the amount', () => {
  assert.equal(applyTax(100, 0.2), 120);
});
