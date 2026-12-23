const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/shipping/shipping.service.ts'), 'utf8');
const orders = fs.readFileSync(path.join(root, 'src/orders/orders.service.ts'), 'utf8');
const destination = fs.readFileSync(path.join(root, 'src/shipping/shipping-destination.ts'), 'utf8');
const dto = fs.readFileSync(path.join(root, 'src/shipping/dto/save-shipping-rate.dto.ts'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'src/store-settings/store-settings.service.ts'), 'utf8');

test('Nigerian state labels normalize to the configured canonical state', () => {
  const ts = require('typescript');
  const vm = require('node:vm');
  const compiled = ts.transpileModule(destination, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const sandbox = { exports: {} };
  vm.runInNewContext(compiled, sandbox);
  const normalize = sandbox.exports.normalizeShippingState;

  assert.equal(normalize('Nigeria', 'Rivers State'), 'Rivers');
  assert.equal(normalize('NG', '  Rivers   State  '), 'Rivers');
  assert.equal(normalize(' nigeria ', 'Federal Capital Territory State'), 'Federal Capital Territory');
  assert.equal(normalize('Ghana', 'Greater Accra State'), 'Greater Accra State');
  assert.equal(normalize('Nigeria', '  Lagos  '), 'Lagos');
  assert.equal(normalize('Nigeria', '  Abia   State  '), 'Abia');
});

test('shipping quote and checkout both apply the same destination normalizer', () => {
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


test('delivery fees are restricted to NGN because checkout totals settle in NGN', () => {
  assert.match(dto, /@IsIn\(\['NGN'\]\) currency\?/);
  assert.match(service, /isActive: true, currency: 'NGN'/);
  assert.match(service, /currency: 'NGN',/);
  assert.match(orders, /isActive: true,\s*currency: 'NGN'/);
  assert.match(settings, /shippingRate\.findMany\(\{\s*where: \{ isActive: true, currency: 'NGN' \}/);
  assert.match(orders, /total: subtotal\.add\(shippingRate\.fee\)/);
});
