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
    order: { id: 'order-cod', orderNumber: 'NXM-COD', customerId: 'buyer-1', status: 'DELIVERED', vendorOrders: [{ id: 'vendor-order-1', vendorId: 'vendor-1', subtotal: 1000, status: 'DELIVERED' }] },
  };
  const prisma = { $transaction: async callback => callback({
    payment: {
      findUnique: async () => payment,
      updateMany: async args => { paymentUpdate = args; return { count: 1 }; },
    },
    order: { update: async () => { orderUpdate = true; } },
    notification: { create: async () => ({}) },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 5 }) },
    vendorLedgerEntry: { createMany: async args => ({ count: args.data.length }) },
  }) };
  const result = await new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-cod');
  assert.equal(result.confirmed, true);
  assert.equal(paymentUpdate.data.status, 'SUCCESS');
  assert.equal(paymentUpdate.data.verifiedById, 'admin-1');
  assert.ok(paymentUpdate.data.verifiedAt instanceof Date);
  assert.equal(orderUpdate, false);
});


test('bank transfer settlement conditionally requires a pending order and submitted reference', async () => {
  let paymentWrite;
  const payment = {
    id: 'payment-bank', orderId: 'order-bank', provider: 'BANK_TRANSFER', status: 'PENDING',
    transferReference: 'BANK-REF-12345',
    order: { id: 'order-bank', orderNumber: 'NXM-BANK', customerId: 'buyer-1', status: 'PENDING', vendorOrders: [] },
  };
  const prisma = { $transaction: async (callback, options) => {
    assert.equal(options.isolationLevel, 'Serializable');
    return callback({
      payment: {
        findUnique: async () => payment,
        updateMany: async args => { paymentWrite = args; return { count: 1 }; },
      },
      order: { updateMany: async () => ({ count: 1 }) },
      notification: { create: async () => ({}) },
      storeSettings: { findUnique: async () => ({ platformCommissionPercent: 5 }) },
      vendorLedgerEntry: { createMany: async args => ({ count: args.data.length }) },
    });
  } };
  await new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-bank');
  assert.equal(paymentWrite.where.transferReference.not, null);
  assert.deepEqual(paymentWrite.where.order.is, { status: 'PENDING' });
});

test('COD settlement rechecks that every seller is delivered in the conditional payment write', async () => {
  let paymentWrite;
  const payment = {
    id: 'payment-cod', orderId: 'order-cod', provider: 'CASH_ON_DELIVERY', status: 'PENDING',
    order: { id: 'order-cod', orderNumber: 'NXM-COD', customerId: 'buyer-1', status: 'DELIVERED', vendorOrders: [{ id: 'vendor-order-2', vendorId: 'vendor-2', subtotal: 2000, status: 'DELIVERED' }] },
  };
  const prisma = { $transaction: async (callback, options) => {
    assert.equal(options.isolationLevel, 'Serializable');
    return callback({
      payment: {
        findUnique: async () => payment,
        updateMany: async args => { paymentWrite = args; return { count: 1 }; },
      },
      order: { updateMany: async () => ({ count: 1 }) },
      notification: { create: async () => ({}) },
      storeSettings: { findUnique: async () => ({ platformCommissionPercent: 5 }) },
      vendorLedgerEntry: { createMany: async args => ({ count: args.data.length }) },
    });
  } };
  await new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-cod');
  assert.deepEqual(paymentWrite.where.order.is, {
    status: { notIn: ['CANCELLED', 'REFUNDED'] },
    vendorOrders: { every: { status: 'DELIVERED' } },
  });
});

test('manual settlement refuses to mark payment successful if the order became cancelled', async () => {
  let notifications = 0;
  const payment = {
    id: 'payment-bank', orderId: 'order-bank', provider: 'BANK_TRANSFER', status: 'PENDING',
    transferReference: 'BANK-REF-12345',
    order: { id: 'order-bank', orderNumber: 'NXM-BANK', customerId: 'buyer-1', status: 'PENDING', vendorOrders: [] },
  };
  const prisma = { $transaction: async callback => callback({
    payment: {
      findUnique: async () => payment,
      updateMany: async args => {
        assert.deepEqual(args.where.order.is, { status: 'PENDING' });
        return { count: 0 };
      },
    },
    order: { updateMany: async () => ({ count: 0 }) },
    notification: { create: async () => { notifications++; } },
  }) };
  await assert.rejects(
    new PaymentsService(prisma).confirmManualPayment('admin-1', 'payment-bank'),
    /processed by another administrator/,
  );
  assert.equal(notifications, 0);
});
