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
  const prisma = { payment: { findUnique: async () => ({
    status: 'SUCCESS', order: { status: 'PAID' },
  }) } };
  const service = new PaymentsService(prisma);
  service.prisma.payment.findUnique = async () => payment;
  let verifiedReference;
  service.reconcile = async reference => { verifiedReference = reference; return { accepted: true, providerStatus: 'success' }; };
  service.prisma.payment.findUnique = async () => ({ status: 'SUCCESS', order: { status: 'PAID' } });
  const result = await service.verifyStalePaystackPaymentForAdmin('payment-1');
  assert.equal(verifiedReference, 'NXM-reference');
  assert.deepEqual(result, { verified: true, providerStatus: 'success', paymentStatus: 'SUCCESS', orderStatus: 'PAID' });
});

test('admin stale Paystack verification refuses recent or non-Paystack payments', async () => {
  const recent = {
    id: 'payment-2', provider: 'PAYSTACK', providerRef: 'ref', status: 'PENDING',
    createdAt: new Date(), order: { status: 'PENDING' },
  };
  const prisma = { payment: { findUnique: async () => recent } };
  await assert.rejects(
    new PaymentsService(prisma).verifyStalePaystackPaymentForAdmin('payment-2'),
    error => error instanceof ConflictException && error.message.includes('not yet eligible'),
  );
});
