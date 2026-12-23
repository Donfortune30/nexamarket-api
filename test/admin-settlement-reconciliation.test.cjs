const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { PaymentsService } = require('../dist/payments/payments.service');

test('administrator ledger recovery is idempotent and records the responsible administrator', async () => {
  let inserted;
  const payment = {
    id: 'payment-1', orderId: 'order-1', status: 'SUCCESS',
    order: {
      id: 'order-1', orderNumber: 'NXM-1001', status: 'PAID',
      vendorOrders: [{ id: 'vendor-order-1', vendorId: 'vendor-1', subtotal: 1000 }],
    },
  };
  const prisma = {
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable');
      return callback({
        payment: { findUnique: async () => payment },
        storeSettings: { findUnique: async () => ({ platformCommissionPercent: 5 }) },
        vendorLedgerEntry: { createMany: async args => { inserted = args.data; return { count: args.data.length }; } },
      });
    },
  };
  const result = await new PaymentsService(prisma).reconcileSettlementLedgerForAdmin('admin-1', 'payment-1');
  assert.deepEqual(result, { reconciled: true, paymentId: 'payment-1', orderId: 'order-1', createdEntries: 2 });
  assert.ok(inserted.every(entry => entry.createdById === 'admin-1'));
  assert.deepEqual(inserted.map(entry => [entry.entryType, Number(entry.amount)]), [
    ['SELLER_CREDIT', 950],
    ['MARKETPLACE_COMMISSION', 50],
  ]);
});

test('administrator ledger recovery refuses non-successful payments before writing', async () => {
  let writes = 0;
  const prisma = {
    $transaction: async callback => callback({
      payment: { findUnique: async () => ({
        id: 'payment-pending', orderId: 'order-1', status: 'PENDING',
        order: { id: 'order-1', orderNumber: 'NXM-1', status: 'PENDING', vendorOrders: [{ id: 'vendor-1', vendorId: 'vendor-1', subtotal: 1000 }] },
      }) },
      storeSettings: { findUnique: async () => ({ platformCommissionPercent: 5 }) },
      vendorLedgerEntry: { createMany: async () => { writes++; return { count: 1 }; } },
    }),
  };
  await assert.rejects(
    new PaymentsService(prisma).reconcileSettlementLedgerForAdmin('admin-1', 'payment-pending'),
    error => error instanceof ConflictException && error.message.includes('verified successful'),
  );
  assert.equal(writes, 0);
});
