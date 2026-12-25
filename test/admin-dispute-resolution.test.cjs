const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ConflictException, ForbiddenException, NotFoundException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('Admin dispute queue validates filters and returns case records with order context', async () => {
  let query;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    orderOperationalCase: {
      findMany: async args => { query = args; return [{ id: 'case-1' }]; },
      count: async () => 1,
      groupBy: async () => [{ status: 'OPEN', _count: { _all: 1 } }],
    },
  };
  const result = await new OrdersService(prisma).listAdminDisputeQueue({ status: 'OPEN', query: 'NXM-1' });
  assert.equal(query.where.status, 'OPEN');
  assert.equal(result.total, 1);
  assert.equal(result.items[0].id, 'case-1');
  assert.equal(result.counts.OPEN, 1);
  await assert.rejects(new OrdersService(prisma).listAdminDisputeQueue({ status: 'INVALID' }),
    error => error instanceof BadRequestException);
});

test('seller response is restricted to the owning approved seller and is recorded in the audit trail', async () => {
  const history = [];
  const notifications = [];
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    orderOperationalCase: {
      findFirst: async () => ({ id: 'case-1', status: 'IN_REVIEW', priority: 'HIGH', order: { orderNumber: 'NXM-1', customerId: 'customer-1' } }),
      update: async () => ({}),
      findUniqueOrThrow: async () => ({ id: 'case-1', history }),
    },
    orderOperationalCaseHistory: { create: async ({ data }) => history.push(data) },
    user: { findMany: async () => [{ id: 'admin-1' }] },
    notification: {
      createMany: async ({ data }) => notifications.push(...data),
      create: async ({ data }) => notifications.push(data),
    },
  };
  const prisma = { $transaction: async (callback, options) => { assert.equal(options.isolationLevel, 'Serializable'); return callback(tx); } };
  const result = await new OrdersService(prisma).respondToOrderCase('seller-owner-1', 'case-1', 'We have checked the shipment and contacted the delivery partner.');
  assert.equal(result.id, 'case-1');
  assert.match(history[0].note, /^Seller response:/);
  assert.equal(history[0].changedById, 'seller-owner-1');
  assert.equal(notifications.length, 2);
});

test('seller responses reject short messages, closed cases and unapproved sellers', async () => {
  const service = new OrdersService({ $transaction: async callback => callback({
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
  }) });
  await assert.rejects(service.respondToOrderCase('seller-1', 'case-1', 'short'),
    error => error instanceof BadRequestException);
  const closed = new OrdersService({ $transaction: async callback => callback({
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    orderOperationalCase: { findFirst: async () => ({ id: 'case-1', status: 'CLOSED', order: { orderNumber: 'NXM-1', customerId: 'customer-1' } }) },
  }) });
  await assert.rejects(closed.respondToOrderCase('seller-1', 'case-1', 'This case has already been closed.'),
    error => error instanceof ConflictException);
  const unapproved = new OrdersService({ $transaction: async callback => callback({
    vendor: { findFirst: async () => null },
  }) });
  await assert.rejects(unapproved.respondToOrderCase('seller-1', 'case-1', 'We have reviewed this issue and will respond.'),
    error => error instanceof ForbiddenException);
});
