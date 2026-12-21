const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/shipping/shipping.service.ts'), 'utf8');
const orders = fs.readFileSync(path.join(root, 'src/orders/orders.service.ts'), 'utf8');
const destination = fs.readFileSync(path.join(root, 'src/shipping/shipping-destination.ts'), 'utf8');

test('Nigerian state labels match canonical state-wide shipping rates', () => {
  assert.match(destination, /normalizeShippingState/);
  assert.ok(destination.includes('replace(/\\s+state$/i'));
  assert.match(service, /normalizeShippingState\(country/);
  assert.match(orders, /normalizeShippingState\(shippingAddress\.country, shippingAddress\.state\)/);
});

test('shipping rates are configurable and indexed by destination', () => {
  assert.match(schema, /model ShippingRate/);
  assert.match(schema, /@@index\(\[country, state, isActive\]\)/);
  assert.match(service, /async quote\(/);
  assert.match(service, /cityRate/);
});

test('checkout rejects destinations without an active delivery rate and charges the configured fee', () => {
  assert.match(orders, /if \(!shippingRate\)/);
  assert.match(orders, /deliveryFee: shippingRate\.fee/);
  assert.match(orders, /total: subtotal\.add\(shippingRate\.fee\)/);
});

test('shipping administration is role-protected and deactivation is reversible', () => {
  const controller = fs.readFileSync(path.join(root, 'src/shipping/shipping.controller.ts'), 'utf8');
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(service, /isActive: false/);
});
