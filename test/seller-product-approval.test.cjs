const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('approved seller can publish a product during creation when ACTIVE is requested', async () => {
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
    name: 'Real product', price: 100, stock: 5, categoryId: 'category-1',
    images: ['https://cdn.example.com/1.jpg','https://cdn.example.com/2.jpg','https://cdn.example.com/3.jpg'],
    status: 'ACTIVE',
  });
  assert.equal(createArgs.data.status, 'ACTIVE');
  assert.equal(result.status, 'ACTIVE');
});

test('seller edits keep an active listing active without requiring admin approval', async () => {
  let updateArgs;
  const tx = {
    product: {
      updateMany: async args => { updateArgs = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'product-1', status: 'ACTIVE' }),
    },
    productStockAdjustment: { create: async () => ({ id: 'adjustment-1' }) },
    productModerationHistory: { create: async () => ({ id: 'history-1' }) },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { findFirst: async () => ({ id: 'product-1', status: 'ACTIVE', stock: 5, images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg', 'https://cdn.example.com/3.jpg'] }) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable');
      return callback(tx);
    },
  };
  const result = await new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { price: 125 });
  assert.equal(updateArgs.data.price, 125);
  assert.equal(updateArgs.data.status, 'ACTIVE');
  assert.deepEqual(updateArgs.where, { id: 'product-1', vendorId: 'vendor-1', status: 'ACTIVE' });
  assert.equal(result.status, 'ACTIVE');
});

test('seller can unpublish their own active listing and the transition is audited', async () => {
  let history;
  const tx = {
    product: {
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'product-1', status: 'DRAFT' }),
    },
    productModerationHistory: { create: async args => { history = args.data; } },
    productStockAdjustment: { create: async () => ({ id: 'adjustment-1' }) },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { findFirst: async () => ({ id: 'product-1', status: 'ACTIVE', stock: 5, images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg', 'https://cdn.example.com/3.jpg'] }) },
    $transaction: async callback => callback(tx),
  };
  await new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { status: 'DRAFT' });
  assert.equal(history.fromStatus, 'ACTIVE');
  assert.equal(history.toStatus, 'DRAFT');
  assert.equal(history.changedById, 'seller-1');
});

test('seller cannot republish a product archived by marketplace administration', async () => {
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { findFirst: async () => ({ id: 'product-1', status: 'ARCHIVED', stock: 5 }) },
  };
  await assert.rejects(
    new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { status: 'ACTIVE' }),
    error => error instanceof ForbiddenException && error.message.includes('marketplace administration'),
  );
});
