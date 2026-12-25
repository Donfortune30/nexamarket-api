const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const service = fs.readFileSync('src/merchandising/merchandising.service.ts', 'utf8');

test('customer purchase categories are derived only from successfully paid orders', () => {
  assert.match(service, /payment:\s*\{\s*is:\s*\{\s*status:\s*PaymentStatus\.SUCCESS\s*\}\s*\}/);
  assert.match(service, /customerId,\s*status:\s*\{\s*in:\s*\[OrderStatus\.PAID, OrderStatus\.PROCESSING, OrderStatus\.SHIPPED, OrderStatus\.DELIVERED\]\s*\},\s*payment:/);
});

test('popular product recommendations exclude unpaid, cancelled and refunded orders', () => {
  assert.match(service, /customerId:\s*\{\s*not:\s*customerId\s*\},\s*status:\s*\{\s*notIn:\s*\[OrderStatus\.CANCELLED, OrderStatus\.REFUNDED\]\s*\},\s*payment:/);
  assert.match(service, /PaymentStatus\.SUCCESS/);
});
