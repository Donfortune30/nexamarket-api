const test = require('node:test');
const assert = require('node:assert/strict');
const { ProductsService } = require('../dist/products/products.service');

test('seller stock alerts fire only when stock crosses from above five to five or below', async () => {
  let stock = 8;
  const notifications = [];
  const tx = {
    product: {
      findFirst: async () => ({ id: 'product-1', name: 'Test item', stock }),
      updateMany: async args => {
        stock = args.data.stock;
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ id: 'product-1', name: 'Test item', stock, updatedAt: new Date() }),
    },
    productStockAdjustment: { create: async () => ({}) },
    notification: { create: async args => { notifications.push(args.data); return {}; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback(tx),
  };
  const service = new ProductsService(prisma);

  await service.updateStock('seller-1', 'product-1', 5);
  await service.updateStock('seller-1', 'product-1', 3);
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0], {
    userId: 'seller-1',
    type: 'LOW_STOCK',
    title: 'Product stock is running low',
    message: 'Test item has 5 unit(s) remaining. Replenish your inventory to avoid missed orders.',
    href: '/vendor/products',
  });

  await service.updateStock('seller-1', 'product-1', 9);
  await service.updateStock('seller-1', 'product-1', 4);
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1].message, 'Test item has 4 unit(s) remaining. Replenish your inventory to avoid missed orders.');
});

test('seller stock alert identifies an item that reaches zero', async () => {
  let stock = 6;
  let notification;
  const tx = {
    product: {
      findFirst: async () => ({ id: 'product-2', name: 'Last item', stock }),
      updateMany: async args => { stock = args.data.stock; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'product-2', name: 'Last item', stock, updatedAt: new Date() }),
    },
    productStockAdjustment: { create: async () => ({}) },
    notification: { create: async args => { notification = args.data; return {}; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    $transaction: async callback => callback(tx),
  };
  await new ProductsService(prisma).updateStock('seller-1', 'product-2', 0);
  assert.equal(notification.title, 'Product is out of stock');
  assert.equal(notification.type, 'LOW_STOCK');
});
