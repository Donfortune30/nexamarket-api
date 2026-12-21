const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('admin can open an order operational case with an initial audit event', async () => {
  const history = [];
  const created = { id: 'case-1', orderId: 'order-1', caseType: 'DELIVERY_EXCEPTION', status: 'OPEN', priority: 'HIGH' };
  const tx = {
    order: { findUnique: async () => ({ id: 'order-1' }) },
    orderOperationalCase: {
      create: async ({ data }) => { assert.equal(data.createdById, 'admin-1'); assert.equal(data.priority, 'HIGH'); return created; },
      findUniqueOrThrow: async () => ({ ...created, history }),
    },
    orderOperationalCaseHistory: { create: async ({ data }) => { history.push(data); return data; } },
  };
  const prisma = { $transaction: async callback => callback(tx) };
  const result = await new OrdersService(prisma).createAdminOrderCase('admin-1', 'order-1', {
    caseType: 'DELIVERY_EXCEPTION', priority: 'HIGH', summary: 'Courier has not collected the parcel.',
  });
  assert.equal(result.id, 'case-1');
  assert.equal(history.length, 1);
  assert.equal(history[0].toStatus, 'OPEN');
  assert.equal(history[0].toPriority, 'HIGH');
  assert.equal(history[0].changedById, 'admin-1');
});

test('admin case updates require a resolution before resolving or closing', async () => {
  const current = { id: 'case-1', status: 'IN_REVIEW', priority: 'HIGH', resolution: null };
  const tx = {
    orderOperationalCase: {
      findUnique: async () => current,
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ ...current, status: 'RESOLVED', resolution: 'Carrier confirmed delivery.' }),
    },
    orderOperationalCaseHistory: { create: async () => ({}) },
  };
  const service = new OrdersService({ $transaction: async callback => callback(tx) });
  await assert.rejects(
    service.updateAdminOrderCase('admin-1', 'case-1', { status: 'RESOLVED' }),
    error => error instanceof BadRequestException,
  );
  const updated = await service.updateAdminOrderCase('admin-1', 'case-1', {
    status: 'RESOLVED', resolution: 'Carrier confirmed delivery.',
  });
  assert.equal(updated.status, 'RESOLVED');
});

test('admin case updates reject empty internal notes and invalid short resolutions', async () => {
  const tx = {
    orderOperationalCase: {
      findUnique: async () => ({ id: 'case-1', status: 'OPEN', priority: 'NORMAL', resolution: null }),
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'case-1' }),
    },
    orderOperationalCaseHistory: { create: async () => ({}) },
  };
  const service = new OrdersService({ $transaction: async callback => callback(tx) });
  await assert.rejects(service.updateAdminOrderCase('admin-1', 'case-1', { note: '  ' }), error => error instanceof BadRequestException);
  await assert.rejects(service.updateAdminOrderCase('admin-1', 'case-1', { resolution: 'Done' }), error => error instanceof BadRequestException);
});
