const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

const originalFetch = global.fetch;
const originalSecret = process.env.PAYSTACK_SECRET_KEY;

test.afterEach(() => {
  global.fetch = originalFetch;
  if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalSecret;
});

test('late successful Paystack verification records funds without reopening a cancelled order', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const payment = {
    id: 'payment-1', orderId: 'order-1', provider: 'PAYSTACK', providerRef: 'NXM-LATE-1',
    status: 'PENDING', amount: 2200,
    order: { id: 'order-1', customerId: 'buyer-1', orderNumber: 'NXM-ORDER-1', status: 'CANCELLED' },
  };
  let paymentWrite;
  let orderWrites = 0;
  const notifications = [];
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-LATE-1', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-1' },
    } }),
  });
  const prisma = {
    payment: { findFirst: async () => payment },
    $transaction: async callback => callback({
      payment: { updateMany: async args => { paymentWrite = args; return { count: 1 }; } },
      order: {
        findUnique: async () => ({ status: 'CANCELLED' }),
        updateMany: async () => { orderWrites++; return { count: 1 }; },
      },
      notification: {
        create: async args => notifications.push(args.data),
        createMany: async args => notifications.push(...args.data),
      },
      user: { findMany: async () => [{ id: 'admin-1' }] },
    }),
  };
  const result = await new PaymentsService(prisma).reconcile('NXM-LATE-1');
  assert.equal(result.accepted, true);
  assert.equal(paymentWrite.data.status, 'SUCCESS');
  assert.equal(orderWrites, 0);
  assert.equal(notifications.length, 2);
  assert.ok(notifications.every(item => item.type === 'PAYMENT_RECONCILIATION_REQUIRED'));
});

test('Paystack retry does not replace an existing pending provider reference', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let calls = 0;
  let writes = 0;
  global.fetch = async url => {
    calls++;
    assert.match(String(url), /\/transaction\/verify\/NXM-EXISTING/);
    return { ok: true, json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-EXISTING', status: 'ongoing', amount: 220000, currency: 'NGN',
    } }) };
  };
  const prisma = {
    order: { findFirst: async () => ({
      id: 'order-1', status: 'PENDING', currency: 'NGN', total: 2200,
      customer: { email: 'buyer@example.test' },
      payment: { id: 'payment-1', provider: 'PAYSTACK', providerRef: 'NXM-EXISTING', status: 'PENDING' },
    }) },
    payment: { updateMany: async () => { writes++; return { count: 1 }; } },
  };
  await assert.rejects(new PaymentsService(prisma).initialize('buyer-1', 'order-1'),
    error => error instanceof ConflictException && error.message.includes('already exists'));
  assert.equal(calls, 1);
  assert.equal(writes, 0);
});

test('ambiguous Paystack initialization failure does not mark the payment failed', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const statuses = [];
  global.fetch = async () => { throw new Error('network timeout'); };
  const prisma = {
    order: { findFirst: async () => ({
      id: 'order-2', status: 'PENDING', currency: 'NGN', total: 2200,
      customer: { email: 'buyer@example.test' },
      payment: { id: 'payment-2', provider: 'PAYSTACK', providerRef: null, status: 'PENDING' },
    }) },
    payment: {
      updateMany: async args => { statuses.push(args.data.status); return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'payment-2' }),
    },
  };
  await assert.rejects(new PaymentsService(prisma).initialize('buyer-1', 'order-2'));
  assert.deepEqual(statuses, ['INITIATED']);
});


test('duplicate late Paystack success cannot overwrite a refunded payment', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let paymentWrite;
  let orderReads = 0;
  let notifications = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-ALREADY-REFUNDED', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-refunded' },
    } }),
  });
  const prisma = {
    payment: {
      findFirst: async () => ({
        id: 'payment-refunded', orderId: 'order-refunded', provider: 'PAYSTACK',
        providerRef: 'NXM-ALREADY-REFUNDED', status: 'REFUNDED', amount: 2200,
        order: { id: 'order-refunded', customerId: 'buyer-1', orderNumber: 'NXM-REFUNDED', status: 'REFUNDED' },
      }),
    },
    $transaction: async callback => callback({
      payment: { updateMany: async args => { paymentWrite = args; return { count: 0 }; } },
      order: { findUnique: async () => { orderReads++; return { status: 'REFUNDED' }; } },
      notification: {
        create: async () => { notifications++; },
        createMany: async () => { notifications++; },
      },
      user: { findMany: async () => [{ id: 'admin-1' }] },
    }),
  };
  const result = await new PaymentsService(prisma).reconcile('NXM-ALREADY-REFUNDED');
  assert.equal(result.accepted, true);
  assert.deepEqual(paymentWrite.where.status.notIn, ['SUCCESS', 'REFUNDED']);
  assert.equal(orderReads, 0);
  assert.equal(notifications, 0);
});
