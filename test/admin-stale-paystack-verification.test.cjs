const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

test('admin stale Paystack list is limited to unresolved referenced payments older than 24 hours', async () => {
  let query;
  const prisma = { payment: { findMany: async args => { query = args; return []; } } };
  const result = await new PaymentsService(prisma).listStalePaystackPaymentsForAdmin();
  assert.deepEqual(result, { payments: [] });
  assert.equal(query.where.provider, 'PAYSTACK');
  assert.deepEqual(query.where.status.in, ['INITIATED', 'PENDING']);
  assert.deepEqual(query.where.providerRef, { not: null });
  assert.ok(query.where.createdAt.lt instanceof Date);
  assert.equal(query.where.order.is.status, 'PENDING');
  assert.equal(query.take, 100);
});

test('admin stale Paystack verification calls the existing provider reconciliation path', async () => {
  const payment = {
    id: 'payment-1', provider: 'PAYSTACK', providerRef: 'NXM-reference',
    status: 'PENDING', createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    order: { status: 'PENDING' },
  };
  let reads = 0;
  const prisma = { payment: { findUnique: async () => {
    reads++;
    return reads === 1 ? payment : { status: 'SUCCESS', order: { status: 'PAID' } };
  } } };
  const service = new PaymentsService(prisma);
  let verifiedReference, verifiedBy;
  service.reconcile = async (reference, adminId) => { verifiedReference = reference; verifiedBy = adminId; return { accepted: true, providerStatus: 'success' }; };
  const result = await service.verifyStalePaystackPaymentForAdmin('admin-1', 'payment-1');
  assert.equal(verifiedReference, 'NXM-reference');
  assert.equal(verifiedBy, 'admin-1');
  assert.deepEqual(result, { verified: true, providerStatus: 'success', paymentStatus: 'SUCCESS', orderStatus: 'PAID' });
});

test('admin stale Paystack verification refuses recent or non-Paystack payments', async () => {
  const recent = {
    id: 'payment-2', provider: 'PAYSTACK', providerRef: 'ref', status: 'PENDING',
    createdAt: new Date(), order: { status: 'PENDING' },
  };
  const prisma = { payment: { findUnique: async () => recent } };
  await assert.rejects(
    new PaymentsService(prisma).verifyStalePaystackPaymentForAdmin('admin-1', 'payment-2'),
    error => error instanceof ConflictException && error.message.includes('not yet eligible'),
  );
});
