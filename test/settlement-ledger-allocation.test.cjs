const test = require('node:test');
const assert = require('node:assert/strict');
const { PaymentsService } = require('../dist/payments/payments.service');
const { ConflictException } = require('@nestjs/common');

function ledgerHarness(rate) {
  const created = [];
  const tx = {
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: rate }) },
    vendorLedgerEntry: { createMany: async args => { created.push(...args.data); return { count: args.data.length }; } },
  };
  return { tx, created };
}

test('confirmed seller allocation applies commission to product subtotal only', async () => {
  const { tx, created } = ledgerHarness(5);
  const service = new PaymentsService({});
  await service.postSettlementLedgerEntries(tx, { id: 'payment-1', orderId: 'order-1' }, {
    id: 'order-1', orderNumber: 'NXM-1001',
    vendorOrders: [{ id: 'vendor-order-1', vendorId: 'vendor-1', subtotal: '30000.00' }],
  });
  assert.deepEqual(created.map(entry => [entry.entryType, Number(entry.amount)]), [
    ['SELLER_CREDIT', 28500],
    ['MARKETPLACE_COMMISSION', 1500],
  ]);
  assert.ok(created.every(entry => entry.sourceKey.includes('payment-1')));
});

test('zero commission credits the full seller product subtotal', async () => {
  const { tx, created } = ledgerHarness(0);
  await new PaymentsService({}).postSettlementLedgerEntries(tx, { id: 'payment-2', orderId: 'order-2' }, {
    id: 'order-2', orderNumber: 'NXM-1002',
    vendorOrders: [{ id: 'vendor-order-2', vendorId: 'vendor-2', subtotal: '12500.00' }],
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].entryType, 'SELLER_CREDIT');
  assert.equal(Number(created[0].amount), 12500);
});

test('unconfigured commission policy does not create financial ledger entries', async () => {
  const { tx, created } = ledgerHarness(null);
  await assert.rejects(
    new PaymentsService({}).postSettlementLedgerEntries(tx, { id: 'payment-3', orderId: 'order-3' }, {
      id: 'order-3', orderNumber: 'NXM-1003',
      vendorOrders: [{ id: 'vendor-order-3', vendorId: 'vendor-3', subtotal: '8000.00' }],
    }),
    error => error instanceof ConflictException && error.message.includes('commission policy'),
  );
  assert.equal(created.length, 0);
});
