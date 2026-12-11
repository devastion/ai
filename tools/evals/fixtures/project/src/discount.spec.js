import assert from 'node:assert/strict';
import { test } from 'node:test';

const isExpired = (expiry, now = new Date()) => expiry < now;

test('a code expiring in a moment is not yet expired', () => {
  const expiry = new Date(Date.now() + Math.floor(Math.random() * 3) - 1);
  assert.equal(isExpired(expiry), false);
});
