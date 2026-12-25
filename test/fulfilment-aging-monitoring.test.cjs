const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('seller fulfilment rows expose elapsed time in the current stage without exposing unpaid delivery details', async () => {
  const now = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: { findMany: async () => [{
      id: 'shipment-1', status: 'PROCESSING', createdAt: new Date(Date.now() - 5 * 3600000),
      statusHistory: [
        { toStatus: 'PENDING', createdAt: new Date(Date.now() - 5 * 3600000) },
        { toStatus: 'PROCESSING', createdAt: now },
      ],
      order: { id: 'order-1', orderNumber: 'NXM-1', status: 'PROCESSING', createdAt: new Date(), shippingAddress: { city: 'Lagos' }, payment: { status: 'PENDING', provider: 'PAYSTACK' }, customer: { firstName: 'A', lastName: 'B' } },
    }] },
  };
  const result = await new OrdersService(prisma).listForVendor('seller-1');
  assert.equal(result.items[0].currentStatusSince.toISOString(), now.toISOString());
  assert.ok(result.items[0].statusAgeHours >= 2.9 && result.items[0].statusAgeHours <= 3.1);
  assert.equal(result.items[0].order.shippingAddress, null);
  assert.equal(result.items[0].order.customer, null);
});

test('Admin fulfilment monitor returns only active paid or COD shipments with current-stage age and counts', async () => {
  let findArgs, groupArgs;
  const started = new Date(Date.now() - 8 * 3600000);
  const prisma = {
    vendorOrder: {
      findMany: async args => {
        findArgs = args;
        return [{
          id: 'shipment-1', status: 'SHIPPED', createdAt: new Date(Date.now() - 12 * 3600000),
          vendor: { id: 'vendor-1', name: 'Seller One' },
          order: { id: 'order-1', orderNumber: 'NXM-1', payment: { status: 'SUCCESS', provider: 'PAYSTACK' } },
          items: [{ quantity: 1, product: { name: 'Desk lamp' } }],
          statusHistory: [{ toStatus: 'SHIPPED', createdAt: started }],
        }];
      },
      groupBy: async args => {
        groupArgs = args;
        return [
          { status: 'PENDING', _count: { _all: 2 } },
          { status: 'PROCESSING', _count: { _all: 3 } },
          { status: 'SHIPPED', _count: { _all: 4 } },
        ];
      },
    },
  };
  const result = await new OrdersService(prisma).getAdminFulfilmentMonitoring('ALL', '25');
  assert.deepEqual(findArgs.where.status, { in: ['PENDING', 'PROCESSING', 'SHIPPED'] });
  assert.deepEqual(findArgs.where.order.is.status, { notIn: ['CANCELLED', 'REFUNDED'] });
  assert.equal(findArgs.where.order.is.OR[0].payment.is.status, 'SUCCESS');
  assert.equal(findArgs.where.order.is.OR[1].payment.is.provider, 'CASH_ON_DELIVERY');
  assert.deepEqual(groupArgs.by, ['status']);
  assert.equal(result.total, 9);
  assert.deepEqual(result.statusCounts, { PENDING: 2, PROCESSING: 3, SHIPPED: 4 });
  assert.equal(result.items[0].currentStatusSince.toISOString(), started.toISOString());
  assert.ok(result.items[0].statusAgeHours >= 7.9 && result.items[0].statusAgeHours <= 8.1);
  assert.equal(result.items[0].order.orderNumber, 'NXM-1');
});

test('Admin fulfilment monitor rejects terminal or unknown status filters', async () => {
  const service = new OrdersService({});
  await assert.rejects(service.getAdminFulfilmentMonitoring('DELIVERED'), error => error instanceof BadRequestException);
  await assert.rejects(service.getAdminFulfilmentMonitoring('NOT_A_STATUS'), error => error instanceof BadRequestException);
});
