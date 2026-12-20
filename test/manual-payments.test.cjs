const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

test('bank transfer reference remains pending until an administrator confirms funds', async () => {
  let saved;
  const prisma = {
    payment: {
      findFirst: async args => {
        assert.equal(args.where.provider, 'BANK_TRANSFER');
        assert.equal(args.where.order.customerId, 'buyer-1');
        return { id: 'payment-1', status: 'PENDING' };
      },
      updateMany: async args => { saved = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ status: 'PENDING', transferReference: saved.data.transferReference }),
    },
  };
  const result = await new PaymentsService(prisma).submitTransferReference('buyer-1', 'order-1', '  BANK-REF-12345  ');
  assert.equal(saved.data.transferReference, 'BANK-REF-12345');
  assert.equal(result.paymentStatus, 'PENDING');
  assert.equal(result.submitted, true);
});

test('COD cannot be confirmed until every seller fulfilment is delivered', async () => {
  let writes = 0;
  const payment = {
    id: 'payment-cod', orderId: 'order-cod', provider: 'CASH_ON_DELIVERY', status: 'PENDING',
    order: { id: 'order-cod', orderNumber: 'NXM-COD', customerId: 'buyer-1', status: 'SHIPPED', vendorOrders: [{ status: 'DELIVERED' }, { status: 'SHIPPED' }] },
  };
  const prisma = { $transaction: async callback => callback({
    payment: { findUnique: async () => payment, updateMany: async () => { writes++; return { count: 1 }; } },
    order: { update: async () => { writes++; } },
    notification: { create: async () => { writes++; } },
  }) };
  await assert.rejects(new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-cod'),
    error => error instanceof ConflictException && error.message.includes('after every seller'));
  assert.equal(writes, 0);
});

test('COD settlement records verifier and does not overwrite delivered order status', async () => {
  let paymentUpdate;
  let orderUpdate = false;
  const payment = {
    id: 'payment-cod', orderId: 'order-cod', provider: 'CASH_ON_DELIVERY', status: 'PENDING',
    order: { id: 'order-cod', orderNumber: 'NXM-COD', customerId: 'buyer-1', status: 'DELIVERED', vendorOrders: [{ status: 'DELIVERED' }] },
  };
  const prisma = { $transaction: async callback => callback({
    payment: {
      findUnique: async () => payment,
      updateMany: async args => { paymentUpdate = args; return { count: 1 }; },
    },
    order: { update: async () => { orderUpdate = true; } },
    notification: { create: async () => ({}) },
  }) };
  const result = await new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-cod');
  assert.equal(result.confirmed, true);
  assert.equal(paymentUpdate.data.status, 'SUCCESS');
  assert.equal(paymentUpdate.data.verifiedById, 'admin-1');
  assert.ok(paymentUpdate.data.verifiedAt instanceof Date);
  assert.equal(orderUpdate, false);
});
