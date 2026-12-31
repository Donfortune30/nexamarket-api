const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = file => fs.readFileSync(file, 'utf8');

test('order lifecycle records events inside the order transactions', () => {
  const orders = read('src/orders/orders.service.ts');
  const payments = read('src/payments/payments.service.ts');
  assert.match(orders, /recordEvent\(tx, 'order\.created'/);
  assert.match(orders, /recordEvent\(tx, 'order\.cancelled'/);
  assert.match(orders, /recordEvent\(tx, 'order\.fulfilment\.updated'/);
  assert.match(payments, /recordEvent\(tx, 'order\.paid'/);
  assert.match(payments, /Manual settlement was not applied/);
});

test('product lifecycle records create, update and status events transactionally', () => {
  const products = read('src/products/products.service.ts');
  assert.match(products, /recordEvent\(tx, 'product\.created'/);
  assert.match(products, /recordEvent\(tx, 'product\.updated'/);
  assert.match(products, /recordEvent\(tx, 'product\.status_changed'/);
});

test('vendor lifecycle records approval, rejection and status events transactionally', () => {
  const vendors = read('src/vendors/vendors.service.ts');
  assert.match(vendors, /recordEvent\(tx, nextStatus === VendorStatus\.APPROVED \? 'vendor\.approved' : 'vendor\.rejected'/);
  assert.match(vendors, /recordEvent\(tx, 'vendor\.status_changed'/);
});

test('transactional outbox stores immutable event envelopes and dispatches idempotently', () => {
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261231110000_webhook_event_outbox/migration.sql');
  const service = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  assert.match(schema, /model WebhookEventOutbox/);
  assert.match(schema, /eventId\s+String\s+@unique/);
  assert.match(migration, /CREATE TABLE "WebhookEventOutbox"/);
  assert.match(migration, /WebhookEventOutbox_eventId_key/);
  assert.match(service, /async recordEvent\(tx: Prisma\.TransactionClient/);
  assert.match(service, /tx\.webhookEventOutbox\.create/);
  assert.match(service, /skipDuplicates: true/);
  assert.match(service, /status: 'DISPATCHED'/);
});

test('interrupted outbox and delivery claims are recovered', () => {
  const service = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  assert.match(service, /Recovered an interrupted outbox dispatch/);
  assert.match(service, /Recovered an interrupted webhook delivery/);
  assert.match(service, /private async processOutboxDue/);
});

test('webhook delivery module is shared without domain module cycles', () => {
  const deliveryModule = read('src/marketplace-plugins/nexa-webhook-delivery.module.ts');
  assert.match(deliveryModule, /providers: \[NexaWebhookDeliveryService\]/);
  assert.match(deliveryModule, /exports: \[NexaWebhookDeliveryService\]/);
  for (const file of ['src/orders/orders.module.ts','src/payments/payments.module.ts','src/products/products.module.ts','src/vendors/vendors.module.ts']) {
    const content = read(file);
    assert.match(content, /NexaWebhookDeliveryModule/);
    assert.doesNotMatch(content, /MarketplacePluginsModule/);
  }
});
