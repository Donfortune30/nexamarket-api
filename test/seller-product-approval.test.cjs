const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('seller cannot publish a product during creation even when ACTIVE is requested', async () => {
  let createArgs;
  const tx = {
    product: { create: async args => { createArgs = args; return { id: 'product-1', ...args.data }; } },
    productStockAdjustment: { create: async () => ({ id: 'adjustment-1' }) },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    category: { findUnique: async () => ({ id: 'category-1' }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).createForVendor('seller-1', {
    name: 'Real product', price: 100, stock: 5, categoryId: 'category-1', status: 'ACTIVE',
  });
  assert.equal(createArgs.data.status, 'DRAFT');
  assert.equal(result.status, 'DRAFT');
});

test('seller content edits atomically return active listing to draft, audit the actor and notify seller', async () => {
  let updateArgs;
  let history;
  let notification;
  const tx = {
    product: {
      updateMany: async args => { updateArgs = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'product-1', status: 'DRAFT' }),
    },
    productModerationHistory: { create: async args => { history = args.data; } },
    notification: { create: async args => { notification = args.data; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { findFirst: async () => ({ id: 'product-1', status: 'ACTIVE' }) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable');
      return callback(tx);
    },
  };
  const result = await new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { price: 125 });
  assert.equal(updateArgs.data.price, 125);
  assert.equal(updateArgs.data.status, 'DRAFT');
  assert.deepEqual(updateArgs.where, { id: 'product-1', vendorId: 'vendor-1', status: 'ACTIVE' });
  assert.equal(history.fromStatus, 'ACTIVE');
  assert.equal(history.toStatus, 'DRAFT');
  assert.equal(history.changedById, 'seller-1');
  assert.equal(notification.userId, 'seller-1');
  assert.equal(notification.type, 'PRODUCT_RESUBMITTED_FOR_REVIEW');
  assert.equal(result.status, 'DRAFT');
});

test('seller cannot directly reactivate a draft listing', async () => {
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { findFirst: async () => ({ id: 'product-1', status: 'DRAFT' }) },
  };
  await assert.rejects(
    new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { status: 'ACTIVE' }),
    error => error instanceof ForbiddenException && error.message.includes('administrators'),
  );
});
