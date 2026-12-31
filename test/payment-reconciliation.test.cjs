const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { PaymentsService: BasePaymentsService } = require('../dist/payments/payments.service');

class PaymentsService extends BasePaymentsService {
  constructor(prisma) {
    const originalPayment = prisma.payment || {};
    const findPayment = async () => {
      if (typeof originalPayment.findFirst === 'function') return originalPayment.findFirst({});
      if (typeof originalPayment.findUnique === 'function') return originalPayment.findUnique({});
      if (typeof originalPayment.findUniqueOrThrow === 'function') return originalPayment.findUniqueOrThrow({});
      return null;
    };
    const attemptFor = async reference => {
      const payment = await findPayment();
      if (!payment) return null;
      return {
        id: 'attempt-1',
        paymentId: payment.id,
        providerRef: reference,
        providerChannel: payment.providerChannel || 'card',
        status: payment.status || 'PENDING',
        amount: payment.amount || 2200,
        currency: payment.currency || 'NGN',
      };
    };
    const payment = Object.create(originalPayment);
    if (typeof originalPayment.findUnique !== 'function') payment.findUnique = async () => findPayment();
    else payment.findUnique = async args => {
      if (args?.include?.order) {
        const full = await findPayment();
        if (full) return full;
      }
      if (args?.select?.id && args?.select?.providerChannel) {
        const full = await findPayment();
        return full ? { id: full.id, providerChannel: full.providerChannel || 'card' } : null;
      }
      return originalPayment.findUnique(args);
    };
    const paymentAttempt = {
      findUnique: async args => attemptFor(args?.where?.providerRef),
      findFirst: async args => attemptFor(args?.where?.providerRef),
      count: async () => 0,
      create: async args => ({ id: 'attempt-new', ...args.data }),
      updateMany: async () => ({ count: 1 }),
    };
    const wrapped = Object.create(prisma);
    wrapped.payment = payment;
    wrapped.paymentAttempt = paymentAttempt;
    const defaultTx = {
      payment,
      paymentAttempt,
      order: prisma.order || {},
      notification: prisma.notification || { create: async () => ({}), createMany: async () => ({ count: 0 }) },
      user: prisma.user || { findMany: async () => [] },
      storeSettings: prisma.storeSettings || {},
      vendorLedgerEntry: prisma.vendorLedgerEntry || {},
    };
    wrapped.$transaction = async (callback, options) => {
      if (typeof prisma.$transaction === 'function') {
        return prisma.$transaction(tx => callback({ ...defaultTx, ...tx, paymentAttempt: tx.paymentAttempt || paymentAttempt }), options);
      }
      return callback(defaultTx);
    };
    super(wrapped);
  }
}

const originalFetch = global.fetch;
const originalSecret = process.env.PAYSTACK_SECRET_KEY;
const originalMode = process.env.PAYSTACK_MODE;
test.beforeEach(() => { process.env.PAYSTACK_MODE = 'live'; });

test.afterEach(() => {
  global.fetch = originalFetch;
  if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
  else process.env.PAYSTACK_SECRET_KEY = originalSecret;
  if (originalMode === undefined) delete process.env.PAYSTACK_MODE;
  else process.env.PAYSTACK_MODE = originalMode;
});

test('late successful Paystack verification records funds without reopening a cancelled order', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const payment = {
    id: 'payment-1', orderId: 'order-1', provider: 'PAYSTACK', providerRef: 'NXM-LATE-1',
    status: 'PENDING', amount: 2200, currency: 'NGN',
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
    error => error instanceof ConflictException && error.message.includes('still pending'));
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
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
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
        providerRef: 'NXM-ALREADY-REFUNDED', status: 'REFUNDED', amount: 2200, currency: 'NGN',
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


test('Paystack initialization reserves a reference only while its order remains pending', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let reservation;
  const prisma = {
    order: { findFirst: async () => ({
      id: 'order-1', customerId: 'buyer-1', status: 'PENDING', currency: 'NGN', total: 2200,
      customer: { email: 'buyer@example.com', firstName: 'Buyer', lastName: 'One' }, payment: null,
    }) },
    payment: {
      updateMany: async args => { if (!reservation) reservation = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'payment-1', providerRef: 'NXM-TEST' }),
    },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
  };
  global.fetch = async (_url, init) => {
    const payload = JSON.parse(init.body);
    return { ok: true, json: async () => ({ status: true, message: 'ok', data: {
      authorization_url: 'https://checkout.example.test', access_code: 'access', reference: payload.reference,
    } }) };
  };
  const result = await new PaymentsService(prisma).initialize('buyer-1', 'order-1');
  assert.equal(result.accessCode, 'access');
  assert.equal(result.reference, reservation.data.providerRef);
  assert.equal('authorizationUrl' in result, false);
  assert.deepEqual(reservation.where.order.is, { customerId: 'buyer-1', status: 'PENDING' });
});

test('bank transfer reference submission uses a conditional write against cancellation', async () => {
  let write;
  const prisma = {
    payment: {
      findFirst: async () => ({ id: 'payment-1', status: 'PENDING' }),
      updateMany: async args => { write = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ status: 'PENDING', transferReference: 'BANK-12345' }),
    },
  };
  const result = await new PaymentsService(prisma).submitTransferReference('buyer-1', 'order-1', 'BANK-12345');
  assert.equal(result.submitted, true);
  assert.deepEqual(write.where.order.is, { customerId: 'buyer-1', status: 'PENDING' });
  assert.equal(write.where.transferReference, null);
});

test('bank transfer reference submission rejects when cancellation wins the race', async () => {
  const prisma = {
    payment: {
      findFirst: async () => ({ id: 'payment-1', status: 'PENDING' }),
      updateMany: async () => ({ count: 0 }),
    },
  };
  await assert.rejects(
    new PaymentsService(prisma).submitTransferReference('buyer-1', 'order-1', 'BANK-12345'),
    /changed before the transfer reference could be saved/,
  );
});



test('Paystack reconciliation rejects mismatched payment identity metadata before writing', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let transactionCalls = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-METADATA-MISMATCH', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-1', orderNumber: 'NXM-ORDER-1', paymentId: 'another-payment' },
    } }),
  });
  const prisma = {
    payment: { findFirst: async () => ({
      id: 'payment-1', orderId: 'order-1', provider: 'PAYSTACK', providerRef: 'NXM-METADATA-MISMATCH',
      status: 'PENDING', amount: 2200, currency: 'NGN',
      order: { id: 'order-1', customerId: 'buyer-1', orderNumber: 'NXM-ORDER-1', status: 'PENDING' },
    }) },
    $transaction: async () => { transactionCalls++; },
  };
  await assert.rejects(
    new PaymentsService(prisma).reconcile('NXM-METADATA-MISMATCH'),
    error => error instanceof ConflictException && error.message.includes('do not match'),
  );
  assert.equal(transactionCalls, 0);
});

test('Paystack reconciliation uses serializable isolation for payment and order state updates', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let isolationLevel;
  let orderWrites = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-SERIALIZABLE', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-1', orderNumber: 'NXM-ORDER-1', paymentId: 'payment-1' },
    } }),
  });
  const prisma = {
    payment: { findFirst: async () => ({
      id: 'payment-1', orderId: 'order-1', provider: 'PAYSTACK', providerRef: 'NXM-SERIALIZABLE',
      status: 'PENDING', amount: 2200, currency: 'NGN',
      order: { id: 'order-1', customerId: 'buyer-1', orderNumber: 'NXM-ORDER-1', status: 'PENDING' },
    }) },
    $transaction: async (callback, options) => {
      isolationLevel = options?.isolationLevel;
      return callback({
        payment: { updateMany: async () => ({ count: 1 }) },
        order: {
          findUnique: async () => ({ status: 'PENDING' }),
          updateMany: async () => { orderWrites++; return { count: 1 }; },
        },
        notification: { create: async () => ({}) },
        user: { findMany: async () => [] },
      });
    },
  };
  const result = await new PaymentsService(prisma).reconcile('NXM-SERIALIZABLE');
  assert.equal(result.accepted, true);
  assert.equal(isolationLevel, 'Serializable');
  assert.equal(orderWrites, 1);
});


test('duplicate Paystack success reconciliation does not repeat order writes or notifications', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let paymentWrite;
  let orderReads = 0;
  let orderWrites = 0;
  let notifications = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-ALREADY-PAID', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-paid', orderNumber: 'NXM-PAID', paymentId: 'payment-paid' },
    } }),
  });
  const prisma = {
    payment: {
      findFirst: async () => ({
        id: 'payment-paid', orderId: 'order-paid', provider: 'PAYSTACK',
        providerRef: 'NXM-ALREADY-PAID', status: 'SUCCESS', amount: 2200, currency: 'NGN',
        order: { id: 'order-paid', customerId: 'buyer-1', orderNumber: 'NXM-PAID', status: 'PAID' },
      }),
    },
    $transaction: async callback => callback({
      payment: { updateMany: async args => { paymentWrite = args; return { count: 0 }; } },
      order: {
        findUnique: async () => { orderReads++; return { status: 'PAID' }; },
        updateMany: async () => { orderWrites++; return { count: 1 }; },
      },
      notification: {
        create: async () => { notifications++; },
        createMany: async () => { notifications++; },
      },
      user: { findMany: async () => [{ id: 'admin-1' }] },
    }),
  };
  const result = await new PaymentsService(prisma).reconcile('NXM-ALREADY-PAID');
  assert.equal(result.accepted, true);
  assert.deepEqual(paymentWrite.where.status.notIn, ['SUCCESS', 'REFUNDED']);
  assert.equal(orderReads, 0);
  assert.equal(orderWrites, 0);
  assert.equal(notifications, 0);
});


test('customer verification does not report a refunded payment as successful', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const payment = {
    id: 'payment-refunded', orderId: 'order-refunded', provider: 'PAYSTACK',
    providerRef: 'NXM-CUSTOMER-REFUNDED', status: 'REFUNDED', amount: 2200, currency: 'NGN',
    order: { id: 'order-refunded', customerId: 'buyer-1', orderNumber: 'NXM-REFUNDED', status: 'REFUNDED' },
  };
  global.fetch = async () => ({ ok: true, json: async () => ({ status: true, message: 'ok', data: {
    reference: 'NXM-CUSTOMER-REFUNDED', status: 'success', amount: 220000, currency: 'NGN',
    metadata: { orderId: 'order-refunded' },
  } }) });
  const prisma = {
    payment: {
      findFirst: async () => payment,
      findUnique: async () => ({ status: 'REFUNDED', order: { status: 'REFUNDED' } }),
    },
    $transaction: async callback => callback({
      payment: { updateMany: async () => ({ count: 0 }) },
    }),
  };
  const result = await new PaymentsService(prisma).verifyForCustomer('buyer-1', 'NXM-CUSTOMER-REFUNDED');
  assert.deepEqual(result, { reference: 'NXM-CUSTOMER-REFUNDED', status: 'refunded' });
});

test('customer verification flags a late payment on a cancelled order for reconciliation', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const payment = {
    id: 'payment-late-cancelled', orderId: 'order-cancelled', provider: 'PAYSTACK',
    providerRef: 'NXM-CUSTOMER-LATE', status: 'PENDING', amount: 2200, currency: 'NGN',
    order: { id: 'order-cancelled', customerId: 'buyer-1', orderNumber: 'NXM-CANCELLED', status: 'CANCELLED' },
  };
  global.fetch = async () => ({ ok: true, json: async () => ({ status: true, message: 'ok', data: {
    reference: 'NXM-CUSTOMER-LATE', status: 'success', amount: 220000, currency: 'NGN',
    metadata: { orderId: 'order-cancelled' },
  } }) });
  const notifications = [];
  const prisma = {
    payment: {
      findFirst: async () => payment,
      findUnique: async () => ({ status: 'SUCCESS', order: { status: 'CANCELLED' } }),
    },
    $transaction: async callback => callback({
      payment: { updateMany: async () => ({ count: 1 }) },
      order: { findUnique: async () => ({ status: 'CANCELLED' }), updateMany: async () => ({ count: 0 }) },
      notification: { create: async args => notifications.push(args.data), createMany: async args => notifications.push(...args.data) },
      user: { findMany: async () => [{ id: 'admin-1' }] },
    }),
  };
  const result = await new PaymentsService(prisma).verifyForCustomer('buyer-1', 'NXM-CUSTOMER-LATE');
  assert.deepEqual(result, { reference: 'NXM-CUSTOMER-LATE', status: 'reconciliation_required' });
  assert.ok(notifications.every(item => item.type === 'PAYMENT_RECONCILIATION_REQUIRED'));
});


test('Paystack checkout does not initialize a new charge while commission policy is missing', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let paymentWrites = 0;
  let providerCalls = 0;
  global.fetch = async () => { providerCalls++; throw new Error('provider must not be called'); };
  const prisma = {
    order: { findFirst: async () => ({
      id: 'order-unconfigured', status: 'PENDING', currency: 'NGN', total: 2200,
      customer: { email: 'buyer@example.test' },
      payment: { id: 'payment-unconfigured', provider: 'PAYSTACK', providerRef: null, status: 'PENDING' },
    }) },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: null }) },
    payment: { updateMany: async () => { paymentWrites++; return { count: 1 }; } },
  };
  await assert.rejects(
    new PaymentsService(prisma).initialize('buyer-1', 'order-unconfigured'),
    error => error instanceof ConflictException && error.message.includes('commission policy'),
  );
  assert.equal(paymentWrites, 0);
  assert.equal(providerCalls, 0);
});

test('reverification backfills missing seller ledger entries for an already successful payment', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  const created = [];
  global.fetch = async () => ({ ok: true, json: async () => ({ status: true, message: 'ok', data: {
    reference: 'NXM-LEDGER-BACKFILL', status: 'success', amount: 100000, currency: 'NGN',
    metadata: { orderId: 'order-paid', orderNumber: 'NXM-PAID', paymentId: 'payment-paid' },
  } }) });
  const prisma = {
    payment: { findFirst: async () => ({
      id: 'payment-paid', orderId: 'order-paid', provider: 'PAYSTACK',
      providerRef: 'NXM-LEDGER-BACKFILL', status: 'SUCCESS', amount: 1000, currency: 'NGN',
      order: {
        id: 'order-paid', customerId: 'buyer-1', orderNumber: 'NXM-PAID', status: 'PAID',
        vendorOrders: [{ id: 'vendor-order-1', vendorId: 'vendor-1', subtotal: 1000 }],
      },
    }) },
    $transaction: async callback => callback({
      payment: { updateMany: async () => ({ count: 0 }) },
      storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
      vendorLedgerEntry: { createMany: async args => { created.push(...args.data); return { count: args.data.length }; } },
    }),
  };
  const result = await new PaymentsService(prisma).reconcile('NXM-LEDGER-BACKFILL');
  assert.equal(result.accepted, true);
  assert.deepEqual(created.map(entry => [entry.entryType, Number(entry.amount)]), [
    ['SELLER_CREDIT', 975],
    ['MARKETPLACE_COMMISSION', 25],
  ]);
  assert.ok(created.every(entry => entry.paymentId === 'payment-paid'));
});


test('Paystack reconciliation rejects a provider currency that differs from the canonical payment currency', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let transactionCalls = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-CURRENCY-MISMATCH', status: 'success', amount: 220000, currency: 'NGN',
      metadata: { orderId: 'order-usd' },
    } }),
  });
  const prisma = {
    payment: { findFirst: async () => ({
      id: 'payment-usd', orderId: 'order-usd', provider: 'PAYSTACK', providerRef: 'NXM-CURRENCY-MISMATCH',
      status: 'PENDING', amount: 2200, currency: 'USD',
      order: { id: 'order-usd', customerId: 'buyer-1', orderNumber: 'NXM-USD', status: 'PENDING' },
    }) },
    $transaction: async () => { transactionCalls++; },
  };
  await assert.rejects(
    new PaymentsService(prisma).reconcile('NXM-CURRENCY-MISMATCH'),
    error => error instanceof ConflictException && error.message.includes('currency or amount'),
  );
  assert.equal(transactionCalls, 0);
});

test('Paystack reconciliation rejects an attempt amount that differs from the canonical payment amount', async () => {
  process.env.PAYSTACK_SECRET_KEY = 'sk_live_test_key';
  let transactionCalls = 0;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ status: true, message: 'ok', data: {
      reference: 'NXM-AMOUNT-MISMATCH', status: 'success', amount: 200000, currency: 'NGN',
      metadata: { orderId: 'order-amount' },
    } }),
  });
  const payment = {
    id: 'payment-amount', orderId: 'order-amount', provider: 'PAYSTACK', providerRef: 'NXM-AMOUNT-MISMATCH',
    status: 'PENDING', amount: 2200, currency: 'NGN',
    order: { id: 'order-amount', customerId: 'buyer-1', orderNumber: 'NXM-AMOUNT', status: 'PENDING' },
  };
  const service = new PaymentsService({
    payment: { findFirst: async () => payment },
    $transaction: async () => { transactionCalls++; },
  });
  service.prisma.paymentAttempt.findUnique = async () => ({
    id: 'attempt-amount', paymentId: payment.id, providerRef: 'NXM-AMOUNT-MISMATCH',
    providerChannel: 'card', status: 'PENDING', amount: 2000, currency: 'NGN',
  });
  await assert.rejects(
    service.reconcile('NXM-AMOUNT-MISMATCH'),
    error => error instanceof ConflictException && error.message.includes('currency or amount'),
  );
  assert.equal(transactionCalls, 0);
});
