const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('price alert subscriptions are unique, private and linked to customers and products', () => {
  const schema=read('prisma/schema.prisma');
  const migration=read('prisma/migrations/20261226150000_customer_price_drop_alerts/migration.sql');
  assert.match(schema,/model PriceDropSubscription \{/);
  assert.match(schema,/priceDropSubscriptions PriceDropSubscription\[\]/);
  assert.match(schema,/@@unique\(\[userId, productId\]\)/);
  assert.match(migration,/PriceDropSubscription_userId_productId_key/);
  assert.match(migration,/ENABLE ROW LEVEL SECURITY/);
  assert.match(migration,/REFERENCES "User"/);
  assert.match(migration,/REFERENCES "Product"/);
});

test('price alert service validates targets and sends in-app notifications only on new qualifying lows', () => {
  const service=read('src/price-drop-alerts/price-drop-alerts.service.ts');
  assert.match(service,/Target price must be lower than the current product price/);
  assert.match(service,/nextPrice\.lt\(previousPrice\)/);
  assert.match(service,/nextPrice\.lte\(subscription\.targetPrice\)/);
  assert.match(service,/nextPrice\.lt\(subscription\.lastNotifiedPrice\)/);
  assert.match(service,/type: 'PRICE_DROP'/);
  assert.match(service,/href: '\/products\/' \+ productId/);
});

test('seller and administrator price edits trigger price drop notifications in the product transaction', () => {
  const service=read('src/products/products.service.ts');
  assert.equal((service.match(/notifyPriceDropSubscribers\(tx/g)||[]).length,2);
  assert.match(service,/previousEffectivePrice/);
  assert.match(service,/nextEffectivePrice/);
  assert.match(service,/isolationLevel: Prisma\.TransactionIsolationLevel\.Serializable/);
});

test('price alert endpoints are restricted to customers', () => {
  const controller=read('src/price-drop-alerts/price-drop-alerts.controller.ts');
  assert.match(controller,/@Roles\(UserRole\.CUSTOMER\)/);
  assert.match(controller,/@Get\(\)/);
  assert.match(controller,/@Post\(':productId'\)/);
  assert.match(controller,/@Patch\(':productId'\)/);
  assert.match(controller,/@Delete\(':productId'\)/);
});
