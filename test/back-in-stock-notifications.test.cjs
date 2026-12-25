const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException, NotFoundException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');
const { notifyBackInStockSubscribers } = require('../dist/products/back-in-stock.util');

test('restock helper notifies each active subscriber once and deactivates the subscriptions', async () => {
  let notificationData, updateArgs;
  const tx = {
    product: { findFirst: async args => {
      assert.equal(args.where.stock.gt, 0);
      assert.equal(args.where.status, 'ACTIVE');
      return { id: 'product-1', name: 'Desk lamp' };
    } },
    backInStockSubscription: {
      findMany: async () => [{ userId: 'customer-1' }, { userId: 'customer-2' }],
      updateMany: async args => { updateArgs = args; return { count: 2 }; },
    },
    notification: { createMany: async args => { notificationData = args.data; return { count: 2 }; } },
  };
  const count = await notifyBackInStockSubscribers(tx, 'product-1');
  assert.equal(count, 2);
  assert.equal(notificationData.length, 2);
  assert.equal(notificationData[0].type, 'BACK_IN_STOCK');
  assert.equal(notificationData[0].href, '/products/product-1');
  assert.match(notificationData[0].message, /Desk lamp is available again/);
  assert.deepEqual(updateArgs.where, { productId: 'product-1', active: true });
  assert.equal(updateArgs.data.active, false);
  assert.ok(updateArgs.data.notifiedAt instanceof Date);
});

test('restock helper does not notify for unpublished products or when no active subscriptions exist', async () => {
  let notified = false;
  const inactive = await notifyBackInStockSubscribers({
    product: { findFirst: async () => null },
    backInStockSubscription: { findMany: async () => [{ userId: 'customer-1' }] },
    notification: { createMany: async () => { notified = true; } },
  }, 'product-1');
  assert.equal(inactive, 0);
  assert.equal(notified, false);

  const noSubscribers = await notifyBackInStockSubscribers({
    product: { findFirst: async () => ({ id: 'product-1', name: 'Desk lamp' }) },
    backInStockSubscription: { findMany: async () => [] },
    notification: { createMany: async () => { notified = true; } },
  }, 'product-1');
  assert.equal(noSubscribers, 0);
  assert.equal(notified, false);
});

test('customer can subscribe to a currently out-of-stock active product', async () => {
  let upsertArgs;
  const service = new ProductsService({
    user: { findFirst: async args => {
      assert.equal(args.where.role, 'CUSTOMER');
      return { id: 'customer-1' };
    } },
    product: { findFirst: async args => {
      assert.equal(args.where.stock, undefined);
      return { id: 'product-1', stock: 0 };
    } },
    backInStockSubscription: { upsert: async args => { upsertArgs = args; return {}; } },
  });
  const result = await service.subscribeBackInStock('customer-1', 'product-1');
  assert.deepEqual(result, { subscribed: true, inStock: false });
  assert.deepEqual(upsertArgs.where.userId_productId, { userId: 'customer-1', productId: 'product-1' });
  assert.equal(upsertArgs.create.active, true);
});

test('customer subscription is not created if the product is already in stock', async () => {
  let upsertCalled = false;
  const service = new ProductsService({
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    product: { findFirst: async () => ({ id: 'product-1', stock: 5 }) },
    backInStockSubscription: { upsert: async () => { upsertCalled = true; } },
  });
  const result = await service.subscribeBackInStock('customer-1', 'product-1');
  assert.equal(result.inStock, true);
  assert.equal(result.subscribed, false);
  assert.equal(upsertCalled, false);
});

test('stock replenishment from zero triggers back-in-stock notifications in the same transaction', async () => {
  let notified = false;
  let productLookup = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback({
      product: {
        findFirst: async () => {
          productLookup += 1;
          return productLookup === 1
            ? { id: 'product-1', name: 'Desk lamp', stock: 0 }
            : { id: 'product-1', name: 'Desk lamp' };
        },
        updateMany: async () => ({ count: 1 }),
        findUniqueOrThrow: async () => ({ id: 'product-1', name: 'Desk lamp', stock: 4 }),
      },
      productStockAdjustment: { create: async () => ({}) },
      notification: { create: async () => ({}) },
      backInStockSubscription: {
        findMany: async () => [{ userId: 'customer-1' }],
        updateMany: async () => ({ count: 1 }),
      },
      notificationCreateMany: { createMany: async () => { notified = true; return { count: 1 }; } },
    }).then(result => result),
  };
  const originalTransaction = prisma.$transaction;
  prisma.$transaction = async callback => originalTransaction(async tx => {
    tx.notification.createMany = async () => { notified = true; return { count: 1 }; };
    return callback(tx);
  });
  const service = new ProductsService(prisma);
  const result = await service.updateStock('seller-1', 'product-1', 4, 'Restocked inventory.');
  assert.equal(result.stock, 4);
  assert.equal(notified, true);
});
