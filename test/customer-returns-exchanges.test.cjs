const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException, BadRequestException, NotFoundException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

function shipment(overrides = {}) {
  return {
    id: 'shipment-1', orderId: 'order-1', status: 'DELIVERED', deliveredAt: new Date(),
    order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', status: 'DELIVERED' },
    vendor: { id: 'vendor-1', name: 'Seller One', ownerId: 'seller-1', status: 'APPROVED' },
    items: [{ id: 'item-1', quantity: 3, product: { name: 'Desk lamp' } }],
    ...overrides,
  };
}

test('customer can request a return for a delivered item with an auditable history and notifications', async () => {
  let created;
  const prisma = { $transaction: async callback => callback({
    vendorOrder: { findFirst: async args => {
      assert.equal(args.where.id, 'shipment-1');
      assert.equal(args.where.orderId, 'order-1');
      assert.equal(args.where.order.is.customerId, 'customer-1');
      assert.equal(args.where.order.is.payment.is.status, 'SUCCESS');
      return shipment();
    } },
    returnRequest: {
      findFirst: async () => null,
      create: async args => { created = args.data; return { id: 'return-1', status: 'REQUESTED', ...args.data }; },
    },
    notification: { create: async () => ({}), createMany: async () => ({ count: 1 }) },
    user: { findMany: async () => [{ id: 'admin-1' }] },
  }) };
  const result = await new OrdersService(prisma).createCustomerReturn('customer-1', 'order-1', 'shipment-1', {
    requestType: 'RETURN', reason: 'The item arrived damaged.',
    items: [{ orderItemId: 'item-1', quantity: 2 }],
  });
  assert.equal(result.status, 'REQUESTED');
  assert.equal(created.customerId, 'customer-1');
  assert.equal(created.vendorOrderId, 'shipment-1');
  assert.deepEqual(created.items, [{ orderItemId: 'item-1', productName: 'Desk lamp', quantity: 2 }]);
  assert.equal(created.history.create.actorRole, 'CUSTOMER');
  assert.equal(created.history.create.toStatus, 'REQUESTED');
});

test('returns are blocked unless the customer owns a delivered shipment with a successful payment', async () => {
  for (const candidate of [
    shipment({ status: 'SHIPPED' }),
    shipment({ deliveredAt: null }),
    shipment({ order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', status: 'DELIVERED' }, vendor: { id: 'vendor-1', name: 'Seller One', ownerId: 'seller-1', status: 'SUSPENDED' } }),
  ]) {
    const service = new OrdersService({ $transaction: async callback => callback({
      vendorOrder: { findFirst: async () => candidate },
    }) });
    await assert.rejects(service.createCustomerReturn('customer-1', 'order-1', 'shipment-1', {
      requestType: 'RETURN', reason: 'The item arrived damaged.',
      items: [{ orderItemId: 'item-1', quantity: 1 }],
    }), error => error instanceof ConflictException);
  }
  const missing = new OrdersService({ $transaction: async callback => callback({
    vendorOrder: { findFirst: async () => null },
  }) });
  await assert.rejects(missing.createCustomerReturn('customer-other', 'order-1', 'shipment-1', {
    requestType: 'RETURN', reason: 'The item arrived damaged.',
    items: [{ orderItemId: 'item-1', quantity: 1 }],
  }), error => error instanceof NotFoundException);
});

test('return requests reject unowned items, excessive quantities, and duplicate active requests', async () => {
  const serviceFor = (active, itemId = 'item-1', quantity = 1) => new OrdersService({
    $transaction: async callback => callback({
      vendorOrder: { findFirst: async () => shipment() },
      returnRequest: { findFirst: async () => active, create: async () => { throw new Error('must not create'); } },
    }),
  });
  await assert.rejects(serviceFor(null, 'other-item').createCustomerReturn('customer-1', 'order-1', 'shipment-1', {
    requestType: 'RETURN', reason: 'The item arrived damaged.',
    items: [{ orderItemId: 'other-item', quantity: 1 }],
  }), error => error instanceof BadRequestException);
  await assert.rejects(serviceFor(null).createCustomerReturn('customer-1', 'order-1', 'shipment-1', {
    requestType: 'RETURN', reason: 'The item arrived damaged.',
    items: [{ orderItemId: 'item-1', quantity: 4 }],
  }), error => error instanceof BadRequestException);
  await assert.rejects(serviceFor({ id: 'existing-return' }).createCustomerReturn('customer-1', 'order-1', 'shipment-1', {
    requestType: 'EXCHANGE', reason: 'The size is not correct.',
    items: [{ orderItemId: 'item-1', quantity: 1 }],
  }), error => error instanceof ConflictException);
});

test('customer can dispatch only an approved return and seller ownership is enforced', async () => {
  let updated;
  let history;
  const current = {
    id: 'return-1', customerId: 'customer-1', status: 'APPROVED',
    order: { orderNumber: 'NXM-1' },
    vendorOrder: { vendor: { ownerId: 'seller-1' } },
  };
  const prisma = { $transaction: async callback => callback({
    returnRequest: {
      findFirst: async () => current,
      updateMany: async args => { updated = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'return-1', status: 'IN_TRANSIT' }),
    },
    returnRequestHistory: { create: async args => { history = args.data; } },
    notification: { create: async () => ({}) },
  }) };
  const result = await new OrdersService(prisma).dispatchCustomerReturn('customer-1', 'return-1');
  assert.equal(result.status, 'IN_TRANSIT');
  assert.deepEqual(updated.where, { id: 'return-1', customerId: 'customer-1', status: 'APPROVED' });
  assert.equal(history.actorRole, 'CUSTOMER');
});

test('seller can approve a requested return and notify the customer and Admin', async () => {
  let write;
  let history;
  const prisma = { $transaction: async callback => callback({
    returnRequest: {
      findFirst: async args => {
        assert.equal(args.where.vendorOrder.is.vendor.is.ownerId, 'seller-1');
        return { id: 'return-1', status: 'REQUESTED', order: { orderNumber: 'NXM-1', customerId: 'customer-1' }, vendorOrder: { status: 'DELIVERED' } };
      },
      updateMany: async args => { write = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'return-1', status: 'APPROVED' }),
    },
    returnRequestHistory: { create: async args => { history = args.data; } },
    notification: { create: async () => ({}), createMany: async () => ({ count: 1 }) },
    user: { findMany: async () => [{ id: 'admin-1' }] },
  }) };
  const result = await new OrdersService(prisma).updateVendorReturn('seller-1', 'return-1', {
    status: 'APPROVED', response: 'Please send the item back in its original packaging.',
  });
  assert.equal(result.status, 'APPROVED');
  assert.equal(write.data.status, 'APPROVED');
  assert.equal(write.data.sellerResponse, 'Please send the item back in its original packaging.');
  assert.equal(history.actorRole, 'VENDOR');
});

test('seller cannot skip customer dispatch or modify another seller return', async () => {
  const wrongOwner = new OrdersService({ $transaction: async callback => callback({
    returnRequest: { findFirst: async () => null },
  }) });
  await assert.rejects(wrongOwner.updateVendorReturn('other-seller', 'return-1', { status: 'APPROVED' }),
    error => error instanceof NotFoundException);
  const invalidTransition = new OrdersService({ $transaction: async callback => callback({
    returnRequest: { findFirst: async () => ({
      id: 'return-1', status: 'REQUESTED',
      order: { orderNumber: 'NXM-1', customerId: 'customer-1' },
      vendorOrder: { status: 'DELIVERED' },
    }) },
  }) });
  await assert.rejects(invalidTransition.updateVendorReturn('seller-1', 'return-1', { status: 'RECEIVED' }),
    error => error instanceof ConflictException);
});

test('Admin can close a received return with an audit note without initiating a refund', async () => {
  let updated;
  let history;
  const prisma = { $transaction: async callback => callback({
    returnRequest: {
      findUnique: async () => ({
        id: 'return-1', status: 'RECEIVED', requestType: 'RETURN',
        order: { orderNumber: 'NXM-1', customerId: 'customer-1' },
      }),
      updateMany: async args => { updated = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'return-1', status: 'CLOSED' }),
    },
    returnRequestHistory: { create: async args => { history = args.data; } },
    notification: { create: async () => ({}) },
  }) };
  const result = await new OrdersService(prisma).updateAdminReturn('admin-1', 'return-1', {
    status: 'CLOSED', note: 'Item inspected; refund can be handled separately.',
  });
  assert.equal(result.status, 'CLOSED');
  assert.equal(updated.data.status, 'CLOSED');
  assert.equal(history.actorRole, 'ADMIN');
  assert.match(history.note, /handled separately/);
});
