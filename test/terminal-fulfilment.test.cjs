const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('seller cannot advance fulfilment when the parent order is cancelled', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback({
      vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
      vendorOrder: {
        findFirst: async () => ({
          id: 'vendor-order-1',
          orderId: 'order-1',
          status: 'PENDING',
          items: [],
          order: {
            id: 'order-1',
            orderNumber: 'NXM-CANCELLED',
            customerId: 'buyer-1',
            status: 'CANCELLED',
            payment: { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
          },
        }),
        updateMany: async () => { writes++; return { count: 1 }; },
      },
      order: { update: async () => { writes++; } },
      notification: { create: async () => { writes++; } },
    }),
  };

  await assert.rejects(
    new OrdersService(prisma).updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING'),
    error => error instanceof ConflictException && error.message.includes('Cancelled or refunded'),
  );
  assert.equal(writes, 0);
});

test('seller cannot advance fulfilment when the parent order is refunded', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback({
      vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
      vendorOrder: {
        findFirst: async () => ({
          id: 'vendor-order-1',
          orderId: 'order-1',
          status: 'PENDING',
          items: [],
          order: {
            id: 'order-1',
            orderNumber: 'NXM-REFUNDED',
            customerId: 'buyer-1',
            status: 'REFUNDED',
            payment: { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
          },
        }),
        updateMany: async () => { writes++; return { count: 1 }; },
      },
      order: { update: async () => { writes++; } },
      notification: { create: async () => { writes++; } },
    }),
  };

  await assert.rejects(
    new OrdersService(prisma).updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING'),
    error => error instanceof ConflictException && error.message.includes('Cancelled or refunded'),
  );
  assert.equal(writes, 0);
});


test('seller fulfilment cannot overwrite a parent order that becomes terminal before the parent update', async () => {
  let notifications = 0;
  let parentUpdate;
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback({
      vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
      vendorOrder: {
        findFirst: async () => ({
          id: 'vendor-order-1',
          orderId: 'order-1',
          status: 'PROCESSING',
          items: [],
          order: {
            id: 'order-1',
            orderNumber: 'NXM-LATE-CANCEL',
            customerId: 'buyer-1',
            status: 'PROCESSING',
            payment: { provider: 'PAYSTACK', status: 'SUCCESS' },
          },
        }),
        updateMany: async () => ({ count: 1 }),
        findMany: async () => [{ status: 'SHIPPED' }],
      },
      vendorOrderStatusHistory: { create: async () => ({}) },
      order: {
        updateMany: async args => { parentUpdate = args; return { count: 0 }; },
      },
      notification: { create: async () => { notifications++; } },
    }),
  };
  await assert.rejects(
    new OrdersService(prisma).updateVendorStatus('seller-1', 'vendor-order-1', 'SHIPPED'),
    error => error instanceof ConflictException && error.message.includes('cancelled or refunded'),
  );
  assert.deepEqual(parentUpdate.where.status, { notIn: ['CANCELLED', 'REFUNDED'] });
  assert.equal(notifications, 0);
});
