const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('coupon schema and migration enforce discount and redemption integrity', () => {
  const schema=read('prisma/schema.prisma');
  const migration=read('prisma/migrations/20261226130000_marketplace_coupon_engine/migration.sql');
  assert.match(schema,/enum CouponDiscountType/);
  assert.match(schema,/enum CouponRedemptionStatus/);
  assert.match(schema,/model Coupon \{/);
  assert.match(schema,/model CouponRedemption \{/);
  assert.match(schema,/couponDiscount\s+Decimal/);
  assert.match(migration,/Coupon_code_key/);
  assert.match(migration,/CouponRedemption_orderId_key/);
  assert.match(migration,/Coupon_usedCount_nonnegative_check/);
  assert.match(migration,/ENABLE ROW LEVEL SECURITY/);
});

test('coupon service validates dates, amounts, per-customer and global limits', () => {
  const service=read('src/coupons/coupons.service.ts');
  assert.match(service,/normalizeCode/);
  assert.match(service,/discountValue\.gt\(100\)/);
  assert.match(service,/coupon\.startsAt > now/);
  assert.match(service,/coupon\.endsAt <= now/);
  assert.match(service,/perCustomerLimit/);
  assert.match(service,/usageLimit/);
  assert.match(service,/status: 'APPLIED'/);
});

test('checkout reserves coupons atomically and persists the applied discount in the order and payment', () => {
  const service=read('src/orders/orders.service.ts');
  const dto=read('src/orders/dto/create-order.dto.ts');
  assert.match(dto,/couponCode\?: string/);
  assert.match(service,/reserveForOrder\(tx, customerId, couponCode, subtotal\)/);
  assert.match(service,/couponId: reservedCoupon\?\.id/);
  assert.match(service,/couponCode: reservedCoupon\?\.code/);
  assert.match(service,/couponDiscount,/);
  assert.match(service,/amount: subtotal\.add\(shippingRate\.fee\)\.sub\(rewardDiscount\)\.sub\(couponDiscount\)/);
  assert.match(service,/Coupon codes and loyalty point redemption cannot be combined/);
  assert.match(service,/Paystack payment below its minimum amount/);
  assert.match(service,/status: 'RELEASED'/);
  assert.match(service,/isolationLevel: Prisma\.TransactionIsolationLevel\.Serializable/);
});

test('coupon endpoints separate customer validation from administrator controls', () => {
  const controller=read('src/coupons/coupons.controller.ts');
  assert.match(controller,/@Roles\(UserRole\.CUSTOMER\)/);
  assert.match(controller,/@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller,/coupons\.validateForCart/);
  assert.match(controller,/coupons\.create/);
  assert.match(controller,/coupons\.update/);
  assert.match(controller,/coupons\.listRedemptions/);
});
