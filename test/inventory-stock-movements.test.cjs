const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { OrdersService } = require('../dist/orders/orders.service');

const address = {
  fullName: 'Ada Buyer', phone: '+2348000000000', addressLine1: '1 Market Road',
  addressLine2: null, postalCode: null, deliveryInstructions: null,
  city: 'Port Harcourt', state: 'Rivers', country: 'Nigeria',
};

test('checkout records an inventory reservation in the same transaction as stock decrement', async () => {
  let movementBatch;
  let stockUpdate;
  const notifications = [];
  const product = {
    id: 'product-1', name: 'Test item', vendorId: 'vendor-1', stock: 7,
    price: new Prisma.Decimal(2500), status: 'ACTIVE',
    vendor: { id: 'vendor-1', name: 'Test seller', ownerId: 'seller-1', status: 'APPROVED' },
  };
  const tx = {
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    cart: { findUnique: async () => ({ id: 'cart-1', items: [{
      productId: product.id, quantity: 2, product,
    }] }) },
    flashSaleItem: { findFirst: async () => null },
    product: { updateMany: async args => { stockUpdate = args; return { count: 1 }; } },
    shippingRate: { findFirst: async () => ({ fee: new Prisma.Decimal(500) }) },
    order: {
      create: async () => ({ id: 'order-1' }),
      findUniqueOrThrow: async () => ({ id: 'order-1' }),
    },
    payment: { create: async () => ({ id: 'payment-1' }) },
    inventoryStockMovement: { createMany: async args => { movementBatch = args.data; } },
    notification: { create: async args => { notifications.push(args.data); return {}; } },
    vendorOrder: { create: async () => ({ id: 'vendor-order-1' }) },
    orderItem: { createMany: async () => ({ count: 1 }) },
    cartItem: { deleteMany: async () => ({ count: 1 }) },
  };
  const prisma = {
    order: { findUnique: async () => null },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
      return callback(tx);
    },
  };
  await new OrdersService(prisma).create('customer-1', 'checkout-key', {
    shippingAddress: address,
    paymentMethod: 'PAYSTACK',
  });
  assert.deepEqual(stockUpdate.data, { stock: { decrement: 2 } });
  assert.equal(movementBatch.length, 1);
  assert.deepEqual(notifications, [{
    userId: 'seller-1',
    type: 'LOW_STOCK',
    title: 'Product stock is running low',
    message: 'Test item has 5 unit(s) remaining after a customer order. Replenish your inventory to avoid missed orders.',
    href: '/vendor/products',
  }]);
  assert.deepEqual(movementBatch[0], {
    productId: 'product-1',
    vendorId: 'vendor-1',
    orderId: 'order-1',
    movementType: 'STOCK_RESERVED',
    quantityDelta: -2,
    stockBefore: 7,
    stockAfter: 5,
    actorId: 'customer-1',
    actorRole: 'CUSTOMER',
    reason: 'Inventory reserved during checkout.',
    sourceKey: 'order-reservation:order-1:product-1',
  });
});

test('unpaid order cancellation records a matching reservation release', async () => {
  let stockMovement;
  let stockRelease;
  const tx = {
    order: {
      findFirst: async () => ({
        id: 'order-2', orderNumber: 'NXM-2', status: 'PENDING', payment: null,
        vendorOrders: [{
          id: 'vendor-order-2', status: 'PENDING',
          items: [{ productId: 'product-2', quantity: 3, flashSaleItemId: null }],
        }],
      }),
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'order-2', status: 'CANCELLED' }),
    },
    vendorOrder: { updateMany: async () => ({ count: 1 }) },
    product: {
      update: async args => {
        stockRelease = args;
        return { stock: 7, vendorId: 'vendor-2' };
      },
    },
    inventoryStockMovement: { create: async args => { stockMovement = args.data; } },
    notification: { create: async () => ({}) },
  };
  const prisma = { $transaction: async callback => callback(tx) };
  await new OrdersService(prisma).cancelPendingOrder('customer-2', 'order-2');
  assert.deepEqual(stockRelease.data, { stock: { increment: 3 } });
  assert.deepEqual(stockMovement, {
    productId: 'product-2',
    vendorId: 'vendor-2',
    orderId: 'order-2',
    movementType: 'RESERVATION_RELEASED',
    quantityDelta: 3,
    stockBefore: 4,
    stockAfter: 7,
    actorId: 'customer-2',
    actorRole: 'CUSTOMER',
    reason: 'Inventory reservation released after unpaid order cancellation.',
    sourceKey: 'order-release:order-2:product-2',
  });
});


test('admin inventory reconciliation reports missing movements only for audited orders without changing stock', async () => {
  const auditedOrder = {
    id: 'order-audited', orderNumber: 'NXM-AUDITED', status: 'PENDING',
    createdAt: new Date('2026-12-22T10:00:00.000Z'),
    items: [
      { productId: 'product-recorded', quantity: 2, product: { name: 'Recorded item' }, vendor: { name: 'Seller A' } },
      { productId: 'product-missing', quantity: 1, product: { name: 'Missing item' }, vendor: { name: 'Seller B' } },
    ],
  };
  let movementQuery;
  let productWrites = 0;
  const prisma = {
    $transaction: async operations => Promise.all(operations),
    order: {
      findMany: async args => {
        assert.equal(args.where.createdAt.gte.toISOString(), '2026-12-21T10:00:00.000Z');
        return [auditedOrder];
      },
      count: async args => {
        assert.equal(args.where.createdAt.gte.toISOString(), '2026-12-21T10:00:00.000Z');
        return 1;
      },
    },
    inventoryStockMovement: {
      findMany: async args => {
        movementQuery = args;
        return [{ orderId: 'order-audited', productId: 'product-recorded' }];
      },
    },
    product: { update: async () => { productWrites += 1; } },
  };
  const report = await new OrdersService(prisma).getAdminInventoryReconciliation();
  assert.equal(report.readOnly, true);
  assert.equal(report.totalOrders, 1);
  assert.equal(report.checkedOrderItems, 2);
  assert.equal(report.discrepancyCount, 1);
  assert.deepEqual(report.discrepancies[0], {
    orderId: 'order-audited',
    orderNumber: 'NXM-AUDITED',
    orderStatus: 'PENDING',
    orderCreatedAt: auditedOrder.createdAt,
    productId: 'product-missing',
    productName: 'Missing item',
    vendorName: 'Seller B',
    orderedQuantity: 1,
    issue: 'MISSING_STOCK_RESERVATION_MOVEMENT',
  });
  assert.deepEqual(movementQuery.where, {
    orderId: { in: ['order-audited'] },
    movementType: 'STOCK_RESERVED',
  });
  assert.equal(productWrites, 0);
});

test('admin inventory reconciliation validates pagination and returns empty pages safely', async () => {
  await assert.rejects(
    () => new OrdersService({}).getAdminInventoryReconciliation('0', '25'),
    /Page must be a positive integer/,
  );
  const prisma = {
    $transaction: async operations => Promise.all(operations),
    order: { findMany: async () => [], count: async () => 0 },
    inventoryStockMovement: { findMany: async () => { throw new Error('No movement query should run for an empty page'); } },
  };
  const report = await new OrdersService(prisma).getAdminInventoryReconciliation('1', '25');
  assert.equal(report.checkedOrders, 0);
  assert.equal(report.discrepancyCount, 0);
  assert.equal(report.pages, 1);
});
