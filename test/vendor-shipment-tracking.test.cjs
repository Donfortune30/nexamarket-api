const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

function setup() {
  const writes = { vendorOrder: null, history: null, notification: null, parentStatus: null };
  const result = { id: 'vendor-order-1', status: 'SHIPPED' };
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PROCESSING', items: [],
        order: { id: 'order-1', orderNumber: 'NXM-SHIP-1', customerId: 'buyer-1', status: 'PROCESSING',
          payment: { status: 'SUCCESS', provider: 'PAYSTACK' } },
      }),
      updateMany: async args => { writes.vendorOrder = args.data; return { count: 1 }; },
      findMany: async () => [{ status: 'SHIPPED' }],
      findUniqueOrThrow: async () => result,
    },
    vendorOrderStatusHistory: { create: async args => { writes.history = args.data; return args.data; } },
    order: { updateMany: async args => { writes.parentStatus = args.data.status; return { count: 1 }; } },
    notification: { create: async args => { writes.notification = args.data; return args.data; } },
  };
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback(tx),
  };
  return { service: new OrdersService(prisma), writes };
}

test('seller can add carrier and tracking details when shipping an order', async () => {
  const { service, writes } = setup();
  const updated = await service.updateVendorStatus('seller-user-1', 'vendor-order-1', 'SHIPPED', {
    carrierName: 'DHL',
    trackingNumber: 'DHL-123456',
    trackingUrl: 'https://www.dhl.com/track?code=DHL-123456',
    estimatedDeliveryAt: '2026-12-28',
  });
  assert.equal(updated.status, 'SHIPPED');
  assert.equal(writes.vendorOrder.status, 'SHIPPED');
  assert.equal(writes.vendorOrder.carrierName, 'DHL');
  assert.equal(writes.vendorOrder.trackingNumber, 'DHL-123456');
  assert.equal(writes.vendorOrder.trackingUrl, 'https://www.dhl.com/track?code=DHL-123456');
  assert.equal(writes.vendorOrder.estimatedDeliveryAt.toISOString().slice(0, 10), '2026-12-28');
  assert.ok(writes.vendorOrder.shippedAt instanceof Date);
  assert.equal(writes.parentStatus, 'SHIPPED');
  assert.match(writes.notification.message, /DHL/);
  assert.match(writes.notification.message, /DHL-123456/);
  assert.match(writes.notification.message, /Estimated delivery/);
});

test('seller can ship an order without carrier tracking for local delivery', async () => {
  const { service, writes } = setup();
  await service.updateVendorStatus('seller-user-1', 'vendor-order-1', 'SHIPPED');
  assert.equal(writes.vendorOrder.carrierName, null);
  assert.equal(writes.vendorOrder.trackingNumber, null);
  assert.equal(writes.vendorOrder.trackingUrl, null);
  assert.equal(writes.vendorOrder.estimatedDeliveryAt, null);
  assert.ok(writes.vendorOrder.shippedAt instanceof Date);
});

test('tracking URLs must use HTTPS even when service is called outside HTTP validation', async () => {
  const { service } = setup();
  await assert.rejects(
    service.updateVendorStatus('seller-user-1', 'vendor-order-1', 'SHIPPED', { trackingUrl: 'http://tracking.example/123' }),
    error => error instanceof BadRequestException && error.message.includes('HTTPS'),
  );
});

test('shipment metadata cannot be supplied while moving to another fulfilment status', async () => {
  const { service } = setup();
  await assert.rejects(
    service.updateVendorStatus('seller-user-1', 'vendor-order-1', 'PROCESSING', { trackingNumber: 'ABC-123' }),
    error => error instanceof BadRequestException,
  );
});
