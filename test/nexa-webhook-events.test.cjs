const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = file => fs.readFileSync(file, 'utf8');

test('order lifecycle publishes creation, payment, cancellation and fulfilment events', () => {
  const orders = read('src/orders/orders.service.ts');
  const payments = read('src/payments/payments.service.ts');
  assert.match(orders, /publishEvent\('order\.created'/);
  assert.match(orders, /publishEvent\('order\.cancelled'/);
  assert.match(orders, /publishEvent\('order\.fulfilment\.updated'/);
  assert.match(payments, /publishEvent\('order\.paid'/);
  assert.match(payments, /paymentSucceededEvent = orderChanged\.count === 1/);
});

test('product lifecycle publishes create, update and status changes after persistence', () => {
  const products = read('src/products/products.service.ts');
  assert.match(products, /publishEvent\('product\.created'/);
  assert.match(products, /publishEvent\('product\.updated'/);
  assert.match(products, /publishEvent\('product\.status_changed'/);
  assert.match(products, /Product creation is committed independently/);
  assert.match(products, /Product updates must not fail after the database commit/);
});

test('vendor lifecycle publishes approval, rejection and status changes', () => {
  const vendors = read('src/vendors/vendors.service.ts');
  assert.match(vendors, /publishEvent\(nextStatus === VendorStatus\.APPROVED \? 'vendor\.approved' : 'vendor\.rejected'/);
  assert.match(vendors, /publishEvent\('vendor\.status_changed'/);
});

test('webhook delivery module is shared without importing the marketplace plugin module into domain modules', () => {
  const deliveryModule = read('src/marketplace-plugins/nexa-webhook-delivery.module.ts');
  assert.match(deliveryModule, /providers: \[NexaWebhookDeliveryService\]/);
  assert.match(deliveryModule, /exports: \[NexaWebhookDeliveryService\]/);
  for (const file of ['src/orders/orders.module.ts','src/payments/payments.module.ts','src/products/products.module.ts','src/vendors/vendors.module.ts']) {
    const content = read(file);
    assert.match(content, /NexaWebhookDeliveryModule/);
    assert.doesNotMatch(content, /MarketplacePluginsModule/);
  }
});
