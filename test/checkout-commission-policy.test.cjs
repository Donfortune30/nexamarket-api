const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

const dto = {
  paymentMethod: 'PAYSTACK',
  shippingAddress: {
    fullName: 'Test Buyer',
    phone: '08000000000',
    addressLine1: '1 Test Street',
    city: 'Port Harcourt',
    state: 'Rivers',
    country: 'Nigeria',
  },
};

test('checkout refuses to create orders before a marketplace commission policy is configured', async () => {
  let writes = 0;
  const prisma = {
    order: { findUnique: async () => null },
    $transaction: async callback => callback({
      user: { findFirst: async () => ({ id: 'buyer-1' }) },
      storeSettings: { findUnique: async () => ({ platformCommissionPercent: null }) },
      cart: { findUnique: async () => { writes++; return { items: [] }; } },
    }),
  };
  await assert.rejects(
    new OrdersService(prisma).create('buyer-1', 'checkout-key', dto),
    error => error instanceof ConflictException && error.message.includes('commission policy'),
  );
  assert.equal(writes, 0);
});

test('checkout accepts a configured zero-percent commission policy without inventing a default', async () => {
  let settingsRead = false;
  const prisma = {
    order: { findUnique: async () => null },
    $transaction: async callback => callback({
      user: { findFirst: async () => ({ id: 'buyer-1' }) },
      storeSettings: { findUnique: async () => { settingsRead = true; return { platformCommissionPercent: 0 }; } },
      cart: { findUnique: async () => ({ items: [] }) },
    }),
  };
  await assert.rejects(new OrdersService(prisma).create('buyer-1', 'checkout-key', dto), /cart is empty/);
  assert.equal(settingsRead, true);
});
