const test = require('node:test');
const assert = require('node:assert/strict');
const { OrdersService } = require('../dist/orders/orders.service');

test('admin fulfilment monitoring exposes carrier, tracking and delivery timestamps', async () => {
  let query;
  const prisma = {
    vendorOrder: {
      findMany: async args => { query = args; return []; },
      groupBy: async () => [],
    },
  };
  const result = await new OrdersService(prisma).getAdminFulfilmentMonitoring('SHIPPED', '25');
  assert.equal(query.where.status, 'SHIPPED');
  for (const field of ['carrierName', 'trackingNumber', 'trackingUrl', 'estimatedDeliveryAt', 'shippedAt', 'deliveredAt']) {
    assert.equal(query.select[field], true, field + ' should be selected for the admin tracking view');
  }
  assert.deepEqual(result.statusCounts, { PENDING: 0, PROCESSING: 0, SHIPPED: 0 });
});
