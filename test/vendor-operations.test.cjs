const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');
const { VendorsService } = require('../dist/vendors/vendors.service');

test('seller dashboard excludes cancelled and refunded orders from gross paid sales', async () => {
  let aggregateArgs;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { count: async () => 0 },
    vendorOrder: {
      groupBy: async () => [],
      aggregate: async args => {
        aggregateArgs = args;
        return { _sum: { subtotal: '12500.00' }, _count: { _all: 2 } };
      },
    },
  };
  const result = await new VendorsService(prisma).getDashboard('seller-1');
  assert.deepEqual(aggregateArgs.where.order.status, { notIn: ['CANCELLED', 'REFUNDED'] });
  assert.deepEqual(aggregateArgs.where.order.payment, { is: { status: 'SUCCESS' } });
  assert.equal(result.paidOrders, 2);
  assert.equal(result.grossPaidOrderValue, 12500);
  assert.match(result.revenueNote, /not a payout or settlement balance/);
});

test('seller suspended after preflight cannot update fulfilment', async () => {
  let fulfilmentWrites = 0;
  const prisma = {
    vendor: {
      findFirst: async () => ({ id: 'vendor-1' }),
    },
    $transaction: async callback => callback({
      vendor: {
        findFirst: async args => {
          assert.deepEqual(args.where, { id: 'vendor-1', ownerId: 'seller-1', status: 'APPROVED' });
          return null;
        },
      },
      vendorOrder: {
        findFirst: async () => { throw new Error('Fulfilment must not be read after suspension is detected'); },
        updateMany: async () => { fulfilmentWrites++; return { count: 1 }; },
      },
      order: { update: async () => { fulfilmentWrites++; } },
      notification: { create: async () => { fulfilmentWrites++; } },
    }),
  };
  await assert.rejects(
    new OrdersService(prisma).updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING'),
    error => error instanceof ForbiddenException && error.message.includes('no longer approved'),
  );
  assert.equal(fulfilmentWrites, 0);
});
