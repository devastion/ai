import assert from 'node:assert/strict';
import { summary } from '../src/summary.js';

const text = summary([
  { name: 'apple', price: 2 },
  { name: 'pear', price: 3 },
]);
assert.equal(text.split('\n')[0], 'Summary');
