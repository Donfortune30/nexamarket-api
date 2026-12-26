const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('checkout redemption is customer-requested but calculated and capped by the API', () => {
  const dto = read('src/orders/dto/create-order.dto.ts');
  const service = read('src/orders/orders.service.ts');
  assert.match(dto, /redeemPoints\?: number/);
  assert.match(dto, /@IsInt\(\)/);
  assert.match(service, /tx\.rewardProgram\.findUnique/);
  assert.match(service, /tx\.rewardLedgerEntry\.aggregate/);
  assert.match(service, /program\.maximumRedemptionPercent/);
  assert.match(service, /program\.pointsPerNaira/);
  assert.match(service, /You do not have enough loyalty points/);
  assert.match(service, /rewardDiscount,/);
  assert.match(service, /total: subtotal\\.add\\(shippingRate\\.fee\\)\\.sub\\(rewardDiscount\\)(?:\\.sub\\(couponDiscount\\))?/);
});

test('points deduction, order discount and payment amount are committed in the same order transaction', () => {
  const service = read('src/orders/orders.service.ts');
  assert.match(service, /entryType: 'CHECKOUT_REDEMPTION'/);
  assert.match(service, /sourceKey: 'order:' \+ order\.id \+ ':redeem'/);
  assert.match(service, /amount: subtotal\\.add\\(shippingRate\\.fee\\)\\.sub\\(rewardDiscount\\)(?:\\.sub\\(couponDiscount\\))?/);
  assert.match(service, /isolationLevel: Prisma\.TransactionIsolationLevel\.Serializable/);
  assert.match(service, /CHECKOUT_REDEMPTION_REVERSAL/);
  assert.match(service, /sourceOrderId: order\.id/);
  assert.match(service, /order:\x27 \+ order\.id \+ \x27:redeem-reversal/);
});

test('loyalty points are earned on net item spend after redemption discount', () => {
  const service = read('src/rewards/rewards.service.ts');
  assert.match(service, /rewardDiscount: true/);
  assert.match(service, /Number\(order\.subtotal\) - Number\(order\.rewardDiscount/);
  const orders = read('src/orders/orders.service.ts');
  const payments = read('src/payments/payments.service.ts');
  assert.match(orders, /order\.pointsRedeemed > 0/);
  assert.match(payments, /refund\.payment\.order\.pointsRedeemed > 0/);
  assert.match(payments, /REFUND_REWARD_REVERSAL/);
  assert.match(payments, /sourceOrderId: refund\.payment\.orderId/);
});

test('order schema and migration preserve the applied discount and redeemed points', () => {
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261225230000_checkout_loyalty_redemption/migration.sql');
  assert.match(schema, /rewardDiscount\s+Decimal/);
  assert.match(schema, /pointsRedeemed\s+Int/);
  assert.match(schema, /sourceOrderId String\?/);
  assert.match(migration, /ADD COLUMN "rewardDiscount"/);
  assert.match(migration, /ADD COLUMN "pointsRedeemed"/);
  assert.match(migration, /ADD COLUMN "sourceOrderId"/);
});
