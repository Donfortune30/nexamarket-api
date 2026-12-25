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
      rewardLedgerEntry: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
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

test('refund completion is blocked while seller fulfilment is processing or in transit', async () => {
  for (const status of ['PROCESSING', 'SHIPPED']) {
    const refund = {
      id: 'refund-active', paymentId: 'payment-active', status: 'PROCESSING',
      payment: { orderId: 'order-active', order: {
        id: 'order-active', orderNumber: 'NXM-ACTIVE', customerId: 'buyer-1', status: 'PAID',
        vendorOrders: [{ id: 'vendor-group-1', status, items: [] }],
      } },
    };
    let writes = 0;
    const prisma = { $transaction: async callback => callback({
      refundRequest: { findUnique: async () => refund, updateMany: async () => { writes++; return { count: 1 }; } },
      payment: { updateMany: async () => { writes++; return { count: 1 }; } },
    }) };
    await assert.rejects(
      new PaymentsService(prisma).updateRefundRequestForAdmin('admin-1', 'refund-active', 'COMPLETED', 'BANK-REF-ACTIVE'),
      error => error instanceof ConflictException && error.message.includes('fulfilment'),
    );
    assert.equal(writes, 0);
  }
});

test('refund completion restores pending inventory, audits the release, and frees flash-sale allocation', async () => {
  const refund = {
    id: 'refund-pending', paymentId: 'payment-pending', status: 'PROCESSING',
    payment: { orderId: 'order-pending', order: {
      id: 'order-pending', orderNumber: 'NXM-PENDING', customerId: 'buyer-1', status: 'PAID',
      vendorOrders: [{ id: 'vendor-group-pending', status: 'PENDING', items: [{ productId: 'product-1', quantity: 3, flashSaleItemId: 'flash-item-1' }] }],
    } },
  };
  let vendorWrite;
  let productWrite;
  let orderWrite;
  let movementWrite;
  let flashSaleWrite;
  const prisma = { $transaction: async callback => callback({
    refundRequest: {
      findUnique: async () => refund,
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'refund-pending', status: 'COMPLETED' }),
    },
    payment: { updateMany: async () => ({ count: 1 }) },
    rewardLedgerEntry: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
    vendorOrder: { updateMany: async args => { vendorWrite = args; return { count: 1 }; } },
    product: { update: async args => { productWrite = args; return { stock: 10, vendorId: 'vendor-1' }; } },
    inventoryStockMovement: { create: async args => { movementWrite = args.data; } },
    flashSaleItem: { updateMany: async args => { flashSaleWrite = args; return { count: 1 }; } },
    order: { updateMany: async args => { orderWrite = args; return { count: 1 }; } },
    notification: { create: async () => ({}) },
  }) };
  await new PaymentsService(prisma).updateRefundRequestForAdmin(
    'admin-1', 'refund-pending', 'COMPLETED', 'BANK-REF-PENDING',
  );
  assert.equal(vendorWrite.data.status, 'CANCELLED');
  assert.deepEqual(productWrite.data.stock, { increment: 3 });
  assert.equal(productWrite.where.id, 'product-1');
  assert.deepEqual(movementWrite, {
    productId: 'product-1', vendorId: 'vendor-1', orderId: 'order-pending',
    movementType: 'RESERVATION_RELEASED', quantityDelta: 3, stockBefore: 7, stockAfter: 10,
    actorId: 'admin-1', actorRole: 'ADMIN',
    reason: 'Inventory reservation released after refund completion.',
    sourceKey: 'refund-release:refund-pending:product-1',
  });
  assert.deepEqual(flashSaleWrite.where, { id: 'flash-item-1', soldQuantity: { gte: 3 } });
  assert.deepEqual(flashSaleWrite.data, { soldQuantity: { decrement: 3 } });
  assert.equal(orderWrite.data.status, 'REFUNDED');
});


test('refund completion is blocked when seller earnings have already been paid out', async () => {
  const refund = {
    id: 'refund-paid-out', paymentId: 'payment-paid-out', status: 'PROCESSING',
    payment: { orderId: 'order-paid-out', order: {
      id: 'order-paid-out', orderNumber: 'NXM-PAID-OUT', customerId: 'buyer-1', status: 'DELIVERED',
      vendorOrders: [],
    } },
  };
  let paymentWrites = 0;
  const prisma = { $transaction: async callback => callback({
    refundRequest: {
      findUnique: async () => refund,
      updateMany: async () => ({ count: 1 }),
    },
    vendorLedgerEntry: { findMany: async () => [{ vendorOrderId: 'vendor-order-1', entryType: 'SELLER_PAYOUT', amount: 25 }] },
    payment: { updateMany: async () => { paymentWrites++; return { count: 1 }; } },
  }) };
  await assert.rejects(
    new PaymentsService(prisma).updateRefundRequestForAdmin('admin-1', 'refund-paid-out', 'COMPLETED', 'BANK-REF-PAID-OUT'),
    error => error instanceof ConflictException && error.message.includes('already been paid out'),
  );
  assert.equal(paymentWrites, 0);
});


test('customers can request a refund only for their own successfully paid order', async () => {
  const payment = {
    id: 'payment-customer', status: 'SUCCESS', amount: 4800, currency: 'NGN',
    order: { id: 'order-customer', orderNumber: 'NXM-CUSTOMER', customerId: 'buyer-7', status: 'DELIVERED' },
  };
  let created;
  let notifications;
  const prisma = {
    $transaction: async callback => callback({
      payment: { findFirst: async args => {
        assert.deepEqual(args.where, { orderId: 'order-customer', order: { customerId: 'buyer-7' } });
        return payment;
      } },
      refundRequest: {
        findUnique: async () => null,
        create: async args => { created = args.data; return { id: 'refund-customer', status: 'REQUESTED', ...args.data }; },
      },
      user: { findMany: async () => [{ id: 'admin-1' }, { id: 'admin-2' }] },
      notification: { createMany: async args => { notifications = args.data; } },
    }),
  };
  const result = await new PaymentsService(prisma).requestRefundForCustomer('buyer-7', 'order-customer', 'The delivered item was damaged.');
  assert.equal(result.status, 'REQUESTED');
  assert.equal(created.paymentId, 'payment-customer');
  assert.equal(created.requestedById, 'buyer-7');
  assert.equal(created.amount, 4800);
  assert.equal(notifications.length, 3);
  assert.ok(notifications.some(item => item.userId === 'buyer-7'));
  assert.ok(notifications.some(item => item.userId === 'admin-1'));
});

test('customer refund requests reject another customer order and unpaid payments', async () => {
  const service = new PaymentsService({
    $transaction: async callback => callback({
      payment: { findFirst: async () => null },
    }),
  });
  await assert.rejects(service.requestRefundForCustomer('buyer-other', 'order-customer', 'The delivered item was damaged.'),
    error => error instanceof require('@nestjs/common').NotFoundException);
  const unpaid = new PaymentsService({
    $transaction: async callback => callback({
      payment: { findFirst: async () => ({
        id: 'payment-unpaid', status: 'PENDING', amount: 100, currency: 'NGN',
        order: { id: 'order-unpaid', orderNumber: 'NXM-U', customerId: 'buyer-1', status: 'PENDING' },
      }) },
    }),
  });
  await assert.rejects(unpaid.requestRefundForCustomer('buyer-1', 'order-unpaid', 'I no longer want this item.'),
    error => error instanceof ConflictException);
});

test('customer refund request status is scoped to the authenticated customer and returns safe fields', async () => {
  const prisma = { payment: { findFirst: async args => {
    assert.deepEqual(args.where, { orderId: 'order-1', order: { customerId: 'buyer-1' } });
    assert.deepEqual(args.select.refundRequest.select, {
      id: true, status: true, amount: true, currency: true, reason: true,
      resolutionNote: true, requestedAt: true, processedAt: true,
    });
    return { refundRequest: { id: 'refund-1', status: 'PROCESSING', reason: 'Item damaged' } };
  } } };
  const result = await new PaymentsService(prisma).getCustomerRefundRequest('buyer-1', 'order-1');
  assert.equal(result.status, 'PROCESSING');
});
