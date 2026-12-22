const test = require('node:test');
const assert = require('node:assert/strict');
const { ProductsService } = require('../dist/products/products.service');

function reviewService({ purchase = null, ownerId = 'seller-1', user = { id: 'customer-1' } } = {}) {
  const calls = { product: null, user: null, purchase: null, upsert: null };
  const prisma = {
    product: { findFirst: async args => { calls.product = args; return { id: 'product-1', vendor: { ownerId } }; } },
    user: { findFirst: async args => { calls.user = args; return user; } },
    orderItem: { findFirst: async args => { calls.purchase = args; return purchase; } },
    productReview: { upsert: async args => { calls.upsert = args; return { id: 'review-1', verifiedPurchase: true }; } },
  };
  return { service: new ProductsService(prisma), calls };
}

test('review submission requires a delivered purchase of the exact product', async () => {
  const { service, calls } = reviewService();
  await assert.rejects(
    service.saveReview('customer-1', 'product-1', { rating: 5 }),
    /after your order has been delivered/,
  );
  assert.equal(calls.purchase.where.productId, 'product-1');
  assert.equal(calls.purchase.where.order.customerId, 'customer-1');
  assert.equal(calls.purchase.where.order.payment.is.OR[0].status, 'SUCCESS');
  assert.equal(calls.purchase.where.OR[0].vendorOrder.status, 'DELIVERED');
  assert.equal(calls.upsert, null);
});

test('delivered paid customer purchase creates a verified review', async () => {
  const { service, calls } = reviewService({ purchase: { id: 'order-item-1' } });
  const result = await service.saveReview('customer-1', 'product-1', {
    rating: 5, title: 'Great product', comment: 'As described.',
  });
  assert.equal(result.verifiedPurchase, true);
  assert.equal(calls.upsert.create.verifiedPurchase, true);
  assert.equal(calls.upsert.update.verifiedPurchase, true);
});

test('seller cannot review their own product', async () => {
  const { service, calls } = reviewService({ ownerId: 'customer-1' });
  await assert.rejects(
    service.saveReview('customer-1', 'product-1', { rating: 4 }),
    /Sellers cannot review their own products/,
  );
  assert.equal(calls.purchase, null);
});

test('inactive or non-customer accounts cannot submit product reviews', async () => {
  const { service, calls } = reviewService({ user: null });
  await assert.rejects(
    service.saveReview('customer-1', 'product-1', { rating: 4 }),
    /Active customer account was not found/,
  );
  assert.equal(calls.user.where.role, 'CUSTOMER');
  assert.equal(calls.purchase, null);
});
