const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException, NotFoundException } = require('@nestjs/common');
const { CustomerDeliveryConfirmationService } = require('../dist/orders/customer-delivery-confirmation.service');

function harness({ shipment = { id: 'shipment-1', status: 'DELIVERED', order: { id: 'order-1', customerId: 'customer-1' } }, previous = null, activeCase = null } = {}) {
  const writes = { history: [], notifications: [], rewards: [] };
  const tx = {
    vendorOrder: {
      findFirst: async () => shipment,
      findUnique: async () => ({ vendor: { ownerId: 'vendor-owner', name: 'Seller' }, order: { orderNumber: 'NXM-100' } }),
    },
    vendorOrderStatusHistory: {
      findFirst: async () => previous,
      create: async ({ data }) => { writes.history.push(data); return { id: 'event-1', createdAt: new Date('2026-12-24T12:00:00Z') }; },
    },
    orderOperationalCase: { findFirst: async () => activeCase },
    notification: { create: async ({ data }) => { writes.notifications.push(data); } },
  };
  const prisma = { $transaction: async (callback, options) => { assert.equal(options.isolationLevel, 'Serializable'); return callback(tx); } };
  const rewards = { awardForCompletedOrder: async (transaction, orderId) => { writes.rewards.push({ transaction, orderId }); } };
  return { service: new CustomerDeliveryConfirmationService(prisma, rewards), writes };
}

test('customer confirms only their delivered shipment and creates an auditable event', async () => {
  const { service, writes } = harness();
  const result = await service.confirm('customer-1', 'order-1', 'shipment-1');
  assert.equal(result.confirmed, true);
  assert.equal(result.alreadyConfirmed, false);
  assert.equal(writes.history[0].fromStatus, 'DELIVERED');
  assert.equal(writes.history[0].toStatus, 'DELIVERED');
  assert.equal(writes.history[0].actorRole, 'CUSTOMER');
  assert.equal(writes.notifications.length, 1);
  assert.equal(writes.rewards.length, 1);
  assert.equal(writes.rewards[0].orderId, 'order-1');
});

test('customer cannot confirm a shipment that is not delivered', async () => {
  const { service } = harness({ shipment: { id: 'shipment-1', status: 'SHIPPED', order: { id: 'order-1', customerId: 'customer-1' } } });
  await assert.rejects(service.confirm('customer-1', 'order-1', 'shipment-1'), error => error instanceof ConflictException);
});

test('confirmation is scoped to the customer and order', async () => {
  const { service } = harness({ shipment: null });
  await assert.rejects(service.confirm('other-customer', 'order-1', 'shipment-1'), error => error instanceof NotFoundException);
});

test('active customer order issues block delivery confirmation', async () => {
  const { service } = harness({ activeCase: { id: 'case-1' } });
  await assert.rejects(service.confirm('customer-1', 'order-1', 'shipment-1'), error => error instanceof ConflictException);
});

test('repeat confirmation is idempotent and does not duplicate history or notifications', async () => {
  const previous = { id: 'event-existing', createdAt: new Date('2026-12-23T12:00:00Z'), changedById: 'customer-1' };
  const { service, writes } = harness({ previous });
  const result = await service.confirm('customer-1', 'order-1', 'shipment-1');
  assert.equal(result.alreadyConfirmed, true);
  assert.equal(writes.history.length, 0);
  assert.equal(writes.notifications.length, 0);
  assert.equal(writes.rewards.length, 0);
});
