const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

const vendor = { id: 'vendor-1', status: 'APPROVED' };

test('seller can schedule publication and configure a lower promotional price', async () => {
  let created;
  const tx = {
    product: { create: async args => { created = args.data; return { id: 'product-1', ...args.data }; } },
    productStockAdjustment: { create: async () => ({ id: 'adjustment-1' }) },
  };
  const prisma = {
    vendor: { findUnique: async () => vendor },
    $transaction: async callback => callback(tx),
  };
  const publishAt = '2027-01-10T12:00:00.000Z';
  const promotionStartsAt = '2027-01-11T12:00:00.000Z';
  const promotionEndsAt = '2027-01-20T12:00:00.000Z';
  await new ProductsService(prisma).createForVendor('seller-1', {
    name: 'Scheduled item', price: 100, stock: 4,
    images: ['https://cdn.example.com/1.jpg','https://cdn.example.com/2.jpg','https://cdn.example.com/3.jpg'],
    status: 'ACTIVE', publishAt, promotionPrice: 80, promotionStartsAt, promotionEndsAt,
  });
  assert.equal(created.publishAt.toISOString(), publishAt);
  assert.equal(Number(created.promotionPrice), 80);
  assert.equal(created.promotionStartsAt.toISOString(), promotionStartsAt);
  assert.equal(created.promotionEndsAt.toISOString(), promotionEndsAt);
});

test('seller cannot set a promotion price equal to or above the regular price', async () => {
  const prisma = { vendor: { findUnique: async () => vendor } };
  await assert.rejects(
    new ProductsService(prisma).createForVendor('seller-1', {
      name: 'Invalid promotion', price: 100, stock: 4,
      images: ['https://cdn.example.com/1.jpg','https://cdn.example.com/2.jpg','https://cdn.example.com/3.jpg'],
      promotionPrice: 100,
    }),
    error => error instanceof BadRequestException && error.message.includes('lower'),
  );
});

test('seller cannot edit regular price below an existing promotion price', async () => {
  const prisma = {
    vendor: { findUnique: async () => vendor },
    product: { findFirst: async () => ({
      id: 'product-1', status: 'ACTIVE', stock: 4, price: 100,
      promotionPrice: { toString: () => '80', valueOf: () => 80 },
      promotionStartsAt: null, promotionEndsAt: null,
    }) },
  };
  await assert.rejects(
    new ProductsService(prisma).updateForVendor('seller-1', 'product-1', { price: 70 }),
    error => error instanceof BadRequestException && error.message.includes('lower'),
  );
});

test('public product listing adds a publication-time gate without overwriting search filters', async () => {
  let query;
  let fallbackQuery;
  const prisma = {
    product: {
      findMany: async args => { if (args.select) { fallbackQuery = args; return []; } query = args; return []; },
      count: async () => 0,
    },
    $transaction: async operations => Promise.all(operations),
  };
  await new ProductsService(prisma).listPublic({ q: 'phone' });
  assert.ok(query.where.AND.some(part => part.OR.some(condition => condition.publishAt === null || condition.publishAt?.lte instanceof Date)));
  assert.equal(query.where.OR.length, 3);
  assert.equal(fallbackQuery.take, 500);
  assert.equal(fallbackQuery.where.OR, undefined);
});
