const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException, BadRequestException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

test('refund requests can only be opened for successful payments and are auditable', async () => {
  const payment = {
    id: 'payment-1', status: 'SUCCESS', amount: 2200, currency: 'NGN',
    order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'buyer-1', status: 'DELIVERED' },
  };
  let created;
  let notification;
  const prisma = {
    $transaction: async callback => callback({
      payment: { findUnique: async () => payment },
      refundRequest: {
        findUnique: async () => null,
        create: async args => { created = args.data; return { id: 'refund-1', status: 'REQUESTED', ...args.data }; },
      },
      notification: { create: async args => { notification = args.data; } },
    }),
  };
  const result = await new PaymentsService(prisma).requestRefundForAdmin('admin-1', 'payment-1', 'Customer return approved');
  assert.equal(result.status, 'REQUESTED');
  assert.equal(created.amount, 2200);
  assert.equal(created.requestedById, 'admin-1');
  assert.equal(notification.userId, 'buyer-1');
});

test('refund completion requires processing state and an external settlement reference', async () => {
  const prisma = { $transaction: async callback => callback({
    refundRequest: { findUnique: async () => ({
      id: 'refund-1', paymentId: 'payment-1', status: 'REQUESTED',
      payment: { order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'buyer-1', status: 'PAID' } },
    }) },
  }) };
  const service = new PaymentsService(prisma);
  await assert.rejects(service.updateRefundRequestForAdmin('admin-1', 'refund-1', 'COMPLETED', 'BANK-REF-12345'),
    error => error instanceof ConflictException && error.message.includes('REQUESTED to COMPLETED'));
});

test('refund completion records the external reference and preserves cancelled order lifecycle', async () => {
  const refund = {
    id: 'refund-1', paymentId: 'payment-1', status: 'PROCESSING',
    payment: { orderId: 'order-1', order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'buyer-1', status: 'CANCELLED' } },
  };
  let refundWrite;
  let paymentWrite;
  let orderWrite;
  let notice;
  const prisma = {
    $transaction: async callback => callback({
      refundRequest: {
        findUnique: async () => refund,
        updateMany: async args => { refundWrite = args; return { count: 1 }; },
        findUniqueOrThrow: async () => ({ id: 'refund-1', status: 'COMPLETED' }),
      },
      payment: { updateMany: async args => { paymentWrite = args; return { count: 1 }; } },
      order: { updateMany: async args => { orderWrite = args; return { count: 0 }; } },
      notification: { create: async args => { notice = args.data; } },
    }),
  };
  const result = await new PaymentsService(prisma).updateRefundRequestForAdmin(
    'admin-1', 'refund-1', 'COMPLETED', 'BANK-REF-12345', 'Refund sent from bank portal',
  );
  assert.equal(result.status, 'COMPLETED');
  assert.equal(refundWrite.data.externalReference, 'BANK-REF-12345');
  assert.equal(refundWrite.data.processedById, 'admin-1');
  assert.equal(paymentWrite.data.status, 'REFUNDED');
  assert.deepEqual(orderWrite.where.status, { notIn: ['CANCELLED', 'REFUNDED'] });
  assert.equal(notice.type, 'REFUND_COMPLETED');
});

test('refund completion rejects a missing external reference before changing state', async () => {
  const service = new PaymentsService({});
  await assert.rejects(service.updateRefundRequestForAdmin('admin-1', 'refund-1', 'COMPLETED', ''),
    error => error instanceof BadRequestException);
});

test('refund workflow migration enables RLS', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '..', 'prisma/migrations/20261220190000_audited_refund_workflow/migration.sql'), 'utf8');
  assert.match(migration, /CREATE TABLE "RefundRequest"/);
  assert.match(migration, /ALTER TABLE public\."RefundRequest" ENABLE ROW LEVEL SECURITY;/);
});
