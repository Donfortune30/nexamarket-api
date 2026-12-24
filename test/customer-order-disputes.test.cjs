const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ConflictException, NotFoundException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('customer can report an issue only on their own active order and Admins are notified', async () => {
  const notifications = [];
  const history = [];
  const tx = {
    order: { findFirst: async () => ({ id: 'order-1', orderNumber: 'NXM-100', status: 'DELIVERED' }) },
    orderOperationalCase: {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 'case-1', ...data }),
      findUniqueOrThrow: async () => ({ id: 'case-1', history }),
    },
    orderOperationalCaseHistory: { create: async ({ data }) => { history.push(data); } },
    user: { findMany: async () => [{ id: 'admin-1' }, { id: 'admin-2' }] },
    notification: { createMany: async ({ data }) => { notifications.push(...data); } },
  };
  const prisma = { $transaction: async (callback, options) => { assert.equal(options.isolationLevel, 'Serializable'); return callback(tx); } };
  const result = await new OrdersService(prisma).createCustomerOrderCase('customer-1', 'order-1', {
    caseType: 'CUSTOMER_DISPUTE', summary: 'The package arrived with a damaged item.',
  });
  assert.equal(result.id, 'case-1');
  assert.equal(history[0].changedById, 'customer-1');
  assert.equal(notifications.length, 2);
  assert.equal(notifications[0].type, 'ORDER_DISPUTE');
});

test('customer order issues reject invalid summaries and unsupported case types', async () => {
  const service = new OrdersService({ $transaction: async callback => callback({
    order: { findFirst: async () => ({ id: 'order-1', status: 'SHIPPED' }) },
    orderOperationalCase: { findFirst: async () => null },
  }) });
  await assert.rejects(service.createCustomerOrderCase('customer-1', 'order-1', {
    caseType: 'CUSTOMER_DISPUTE', summary: 'short',
  }), error => error instanceof BadRequestException);
  await assert.rejects(service.createCustomerOrderCase('customer-1', 'order-1', {
    caseType: 'OTHER', summary: 'This is a sufficiently detailed issue.',
  }), error => error instanceof BadRequestException);
});

test('customer cannot open a duplicate active case or a case on a cancelled order', async () => {
  const duplicate = new OrdersService({ $transaction: async callback => callback({
    order: { findFirst: async () => ({ id: 'order-1', status: 'SHIPPED' }) },
    orderOperationalCase: { findFirst: async () => ({ id: 'existing-case' }) },
  }) });
  await assert.rejects(duplicate.createCustomerOrderCase('customer-1', 'order-1', {
    caseType: 'DELIVERY_EXCEPTION', summary: 'The delivery is overdue and tracking has stopped.',
  }), error => error instanceof ConflictException);

  const cancelled = new OrdersService({ $transaction: async callback => callback({
    order: { findFirst: async () => ({ id: 'order-1', status: 'CANCELLED' }) },
  }) });
  await assert.rejects(cancelled.createCustomerOrderCase('customer-1', 'order-1', {
    caseType: 'CUSTOMER_DISPUTE', summary: 'I need help resolving this cancelled order.',
  }), error => error instanceof ConflictException);
});

test('customer issue history is scoped to the authenticated customer order', async () => {
  let query;
  const prisma = {
    order: { findFirst: async args => { query = args.where; return null; } },
  };
  await assert.rejects(new OrdersService(prisma).listCustomerOrderCases('customer-1', 'order-2'),
    error => error instanceof NotFoundException);
  assert.deepEqual(query, { id: 'order-2', customerId: 'customer-1' });
});
