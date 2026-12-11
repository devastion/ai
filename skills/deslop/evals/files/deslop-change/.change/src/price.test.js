import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTax, applyTaxRounded } from './price.js';

test('adds tax to the amount', () => {
  assert.equal(applyTax(100, 0.2), 120);
});

test('rounds the taxed amount to cents', () => {
  assert.equal(applyTaxRounded(9.99, 0.07), 10.69);
});
