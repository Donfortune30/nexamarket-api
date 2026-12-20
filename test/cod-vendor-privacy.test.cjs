const test = require('node:test');
const assert = require('node:assert/strict');
const { OrdersService } = require('../dist/orders/orders.service');

test('seller receives delivery details for active COD fulfilment', async () => {
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: { findMany: async () => [{
      id: 'vendor-order-1',
      status: 'PROCESSING',
      order: {
        id: 'order-1',
        status: 'PROCESSING',
        shippingAddress: { fullName: 'Customer One', addressLine1: '12 Test Road' },
        payment: { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
        customer: { firstName: 'Customer', lastName: 'One' },
      },
    }] },
  };
  const result = await new OrdersService(prisma).listForVendor('seller-1');
  assert.equal(result.items[0].order.shippingAddress.addressLine1, '12 Test Road');
  assert.equal(result.items[0].order.customer.firstName, 'Customer');
});

test('seller does not receive delivery details for cancelled COD fulfilment', async () => {
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: { findMany: async () => [{
      id: 'vendor-order-1',
      status: 'CANCELLED',
      order: {
        id: 'order-1',
        status: 'CANCELLED',
        shippingAddress: { fullName: 'Customer One', addressLine1: '12 Test Road' },
        payment: { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
        customer: { firstName: 'Customer', lastName: 'One' },
      },
    }] },
  };
  const result = await new OrdersService(prisma).listForVendor('seller-1');
  assert.equal(result.items[0].order.shippingAddress, null);
  assert.equal(result.items[0].order.customer, null);
});

test('seller does not receive delivery details for cancelled seller group on an otherwise active COD order', async () => {
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: { findMany: async () => [{
      id: 'vendor-order-1',
      status: 'CANCELLED',
      order: {
        id: 'order-1',
        status: 'PROCESSING',
        shippingAddress: { fullName: 'Customer One', addressLine1: '12 Test Road' },
        payment: { provider: 'CASH_ON_DELIVERY', status: 'PENDING' },
        customer: { firstName: 'Customer', lastName: 'One' },
      },
    }] },
  };
  const result = await new OrdersService(prisma).listForVendor('seller-1');
  assert.equal(result.items[0].order.shippingAddress, null);
  assert.equal(result.items[0].order.customer, null);
});
