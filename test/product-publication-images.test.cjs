const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('seller cannot publish a draft without at least three product photos', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: {
      findFirst: async () => ({
        id: 'product-1', name: 'Wrist watch', status: 'DRAFT', stock: 3,
        price: '2500.00', promotionPrice: null, promotionStartsAt: null,
        promotionEndsAt: null, images: [],
      }),
    },
    $transaction: async () => { writes += 1; },
  };
  const service = new ProductsService(prisma);
  await assert.rejects(
    service.updateForVendor('seller-1', 'product-1', { status: 'ACTIVE' }),
    error => error instanceof BadRequestException && error.message.includes('at least 3 product photos'),
  );
  assert.equal(writes, 0);
});

test('administrator cannot activate a listing without at least three product photos', async () => {
  let writes = 0;
  const prisma = {
    product: {
      findUnique: async () => ({
        id: 'product-1', name: 'Wrist watch', status: 'DRAFT', stock: 3,
        vendorId: 'vendor-1', images: [],
        vendor: { status: 'APPROVED', ownerId: 'seller-1' },
      }),
    },
    $transaction: async () => { writes += 1; },
  };
  const service = new ProductsService(prisma);
  await assert.rejects(
    service.moderateProduct('admin-1', 'product-1', { status: 'ACTIVE' }),
    error => error instanceof BadRequestException && error.message.includes('at least 3 product photos'),
  );
  assert.equal(writes, 0);
});

test('seller cannot create an active listing without at least three product photos', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async () => { writes += 1; },
  };
  const service = new ProductsService(prisma);
  await assert.rejects(
    service.createForVendor('seller-1', {
      name: 'Wrist watch', price: 2500, stock: 7, images: [],
    }),
    error => error instanceof BadRequestException && error.message.includes('at least 3 product photos'),
  );
  assert.equal(writes, 0);
});

test('seller cannot remove required photos from an active listing without first unpublishing it', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: {
      findFirst: async () => ({
        id: 'product-1', name: 'Wrist watch', status: 'ACTIVE', stock: 3,
        price: '2500.00', promotionPrice: null, promotionStartsAt: null,
        promotionEndsAt: null, images: ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg', 'https://cdn.example/3.jpg'],
      }),
    },
    $transaction: async () => { writes += 1; },
  };
  const service = new ProductsService(prisma);
  await assert.rejects(
    service.updateForVendor('seller-1', 'product-1', { images: [] }),
    error => error instanceof BadRequestException && error.message.includes('at least 3 product photos'),
  );
  assert.equal(writes, 0);
});
