'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { emailValid, safeEqual } = require('../nexamail/server');

test('NexaMail accepts syntactically valid email addresses', () => {
  assert.equal(emailValid('buyer@example.com'), true);
  assert.equal(emailValid('first.last+shop@example.co.uk'), true);
});
test('NexaMail rejects malformed and oversized addresses', () => {
  for (const value of ['', 'not-an-email', 'a@b', 'a b@example.com', 'x'.repeat(250)+'@example.com', null]) assert.equal(emailValid(value), false);
});
test('NexaMail bearer secret comparison is exact and rejects missing values', () => {
  assert.equal(safeEqual('secret-value','secret-value'), true);
  assert.equal(safeEqual('secret-value','secret-value2'), false);
  assert.equal(safeEqual(undefined,'secret-value'), false);
  assert.equal(safeEqual('',''), false);
});
