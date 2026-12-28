const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ConflictException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('seller product creation records its initial stock balance', async () => {
  const adjustments = [];
  const tx = {
    product: { create: async ({ data }) => ({ id: 'product-1', ...data }) },
    productStockAdjustment: { create: async ({ data }) => { adjustments.push(data); } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).createForVendor('seller-1', {
    name: 'Stocked item', price: 2500, stock: 12, images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg', 'https://cdn.example.com/3.jpg'],
  });
  assert.equal(result.id, 'product-1');
  assert.equal(adjustments.length, 1);
  assert.equal(adjustments[0].previousStock, 0);
  assert.equal(adjustments[0].newStock, 12);
  assert.equal(adjustments[0].quantityDelta, 12);
  assert.equal(adjustments[0].changedById, 'seller-1');
});

test('seller stock edits use an optimistic stock guard and append an adjustment record', async () => {
  const adjustments = [];
  const tx = {
    product: {
      findFirst: async () => ({ id: 'product-1', name: 'Item', stock: 8 }),
      updateMany: async args => { assert.equal(args.where.stock, 8); return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'product-1', name: 'Item', stock: 13 }),
    },
    productStockAdjustment: { create: async ({ data }) => { adjustments.push(data); } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).updateStock('seller-1', 'product-1', 13, 'Received new supplier stock');
  assert.equal(result.stock, 13);
  assert.deepEqual(adjustments[0], {
    productId: 'product-1', vendorId: 'vendor-1', previousStock: 8, newStock: 13,
    quantityDelta: 5, changedById: 'seller-1', actorRole: 'VENDOR', reason: 'Received new supplier stock',
  });
});

test('seller stock edits reject stale writes and malformed reasons without creating an audit record', async () => {
  let writes = 0;
  const tx = {
    product: {
      findFirst: async () => ({ id: 'product-1', name: 'Item', stock: 8 }),
      updateMany: async () => ({ count: 0 }),
    },
    productStockAdjustment: { create: async () => { writes++; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback(tx),
  };
  const service = new ProductsService(prisma);
  await assert.rejects(service.updateStock('seller-1', 'product-1', 13, 'ok'), error => error instanceof BadRequestException);
  await assert.rejects(service.updateStock('seller-1', 'product-1', 13), error => error instanceof ConflictException);
  assert.equal(writes, 0);
});
