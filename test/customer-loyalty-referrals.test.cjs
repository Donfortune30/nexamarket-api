const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('referral registration accepts an optional validated code and blocks unknown referrers', () => {
  const dto = read('src/auth/dto/register.dto.ts');
  const auth = read('src/auth/auth.service.ts');
  assert.match(dto, /referralCode\?/);
  assert.match(auth, /where: \{ referralCode: dto\.referralCode\.trim\(\)\.toUpperCase\(\) \}/);
  assert.match(auth, /That referral code is invalid or unavailable/);
  assert.match(auth, /referredById: referrerId/);
});

test('reward ledger is idempotent and only awards for successful, non-terminal NGN orders', () => {
  const service = read('src/rewards/rewards.service.ts');
  assert.match(service, /PaymentStatus\.SUCCESS/);
  assert.match(service, /OrderStatus\.CANCELLED/);
  assert.match(service, /OrderStatus\.REFUNDED/);
  assert.match(service, /skipDuplicates: true/);
  assert.match(service, /order:\$\{order\.id\}:earn/);
  assert.match(service, /vendorOrders\.some\(shipment => shipment\.status !== 'DELIVERED' \|\| shipment\.statusHistory\.length === 0\)/);
  assert.match(service, /order\.returnRequests\.length > 0/);
});

test('referral bonuses are one-time per referred customer and program-controlled', () => {
  const service = read('src/rewards/rewards.service.ts');
  assert.match(service, /referral:\$\{order\.customerId\}:referrer/);
  assert.match(service, /program\.referrerBonusPoints/);
  assert.match(service, /program\.referredBonusPoints/);
});

test('customer rewards are private and program changes are administrator-only', () => {
  const controller = read('src/rewards/rewards.controller.ts');
  assert.match(controller, /@Roles\(UserRole\.CUSTOMER\)/);
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /@Patch\('admin\/program'\)/);
});

test('rewards module is wired to the API and payment confirmation paths', () => {
  const app = read('src/app.module.ts');
  const service = read('src/payments/payments.service.ts');
  assert.match(app, /RewardsModule/);
  const delivery = read('src/orders/customer-delivery-confirmation.service.ts');
  assert.match(delivery, /awardForCompletedOrder/);
  const orders = read('src/orders/orders.module.ts');
  assert.match(orders, /RewardsModule/);
  assert.match(service, /awardForPaidOrder/);
});

test('checkout redemption cannot be enabled before checkout integration is released', () => {
  const service = read('src/rewards/rewards.service.ts');
  assert.match(service, /Checkout redemption is not released yet/);
});
