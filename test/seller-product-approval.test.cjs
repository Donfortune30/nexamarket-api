const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('seller cannot publish a product during creation even when ACTIVE is requested', async () => {
  let createArgs;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    category: { findUnique: async () => ({ id: 'category-1' }) },
    product: { create: async args => { createArgs = args; return { id: 'product-1', ...args.data }; } },
  };
  const result = await new ProductsService(prisma).createForVendor('seller-1', {
    name: 'Real product', price: 100, stock: 5, categoryId: 'category-1', status: 'ACTIVE',
  });
  assert.equal(createArgs.data.status, 'DRAFT');
  assert.equal(result.status, 'DRAFT');
});

test('seller content edits automatically return an active listing to draft for re-review', async () => {
  let updateArgs;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: {
      findFirst: async () => ({ id: 'product-1', status: 'ACTIVE' }),
      update: async args => { updateArgs = args; return { id: 'product-1', status: args.data.status ?? 'ACTIVE' }; },
    },
  };
  const result = await new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { price: 125 });
  assert.equal(updateArgs.data.price, 125);
  assert.equal(updateArgs.data.status, 'DRAFT');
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
