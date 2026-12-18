const test = require('node:test');
const assert = require('node:assert/strict');
const { UnauthorizedException, ConflictException } = require('@nestjs/common');
const { hash } = require('bcryptjs');
const { AuthService } = require('../dist/auth/auth.service');
const { OrdersService } = require('../dist/orders/orders.service');

const jwt = { signAsync: async () => 'signed-access-token' };
const config = { get: () => 'x'.repeat(48) };

test('registration normalizes email and creates a customer account', async () => {
  let created;
  const prisma = {
    user: {
      findUnique: async () => null,
      create: async ({ data }) => {
        created = data;
        return { id: 'customer-1', email: data.email, firstName: data.firstName, lastName: data.lastName, role: data.role, createdAt: new Date() };
      },
    },
  };
  const service = new AuthService(prisma, jwt, config);
  const result = await service.register({ email: '  BUYER@EXAMPLE.COM ', firstName: ' Ada ', lastName: ' Buyer ', password: 'Strong!Password123' });
  assert.equal(created.email, 'buyer@example.com');
  assert.equal(created.firstName, 'Ada');
  assert.equal(created.role, 'CUSTOMER');
  assert.notEqual(created.passwordHash, 'Strong!Password123');
  assert.equal(result.accessToken, 'signed-access-token');
  assert.equal(result.user.email, 'buyer@example.com');
});

test('login rejects an incorrect password without disclosing account details', async () => {
  const passwordHash = await hash('Correct!Password123', 4);
  const prisma = { user: { findUnique: async () => ({
    id: 'customer-1', email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer',
    role: 'CUSTOMER', isActive: true, passwordHash,
  }) } };
  const service = new AuthService(prisma, jwt, config);
  await assert.rejects(
    service.login({ email: 'buyer@example.com', password: 'Wrong!Password123' }),
    error => error instanceof UnauthorizedException && error.message.includes('Email or password is incorrect'),
  );
});

test('login issues a token only after verifying the password and active account', async () => {
  const passwordHash = await hash('Correct!Password123', 4);
  const prisma = { user: { findUnique: async () => ({
    id: 'customer-1', email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer',
    role: 'CUSTOMER', isActive: true, passwordHash,
  }) } };
  const service = new AuthService(prisma, jwt, config);
  const result = await service.login({ email: 'BUYER@example.com', password: 'Correct!Password123' });
  assert.equal(result.accessToken, 'signed-access-token');
  assert.equal(result.user.id, 'customer-1');
  assert.equal(Object.hasOwn(result.user, 'passwordHash'), false);
});

test('seller fulfilment cannot start before payment is confirmed', async () => {
  let updateCalled = false;
  const tx = {
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PENDING',
        order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', payment: { status: 'PENDING' } },
      }),
      updateMany: async () => { updateCalled = true; return { count: 1 }; },
    },
  };
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback(tx),
  };
  const service = new OrdersService(prisma);
  await assert.rejects(service.updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING'),
    error => error instanceof ConflictException && error.message.includes('awaiting confirmed payment'));
  assert.equal(updateCalled, false);
});

test('seller can advance a paid order and the customer receives a status notification', async () => {
  let parentStatus;
  let notification;
  const tx = {
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PROCESSING',
        order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', payment: { status: 'SUCCESS' } },
      }),
      updateMany: async () => ({ count: 1 }),
      findMany: async () => [{ status: 'SHIPPED' }],
      findUniqueOrThrow: async () => ({ id: 'vendor-order-1', status: 'SHIPPED' }),
    },
    order: { update: async ({ data }) => { parentStatus = data.status; } },
    notification: { create: async ({ data }) => { notification = data; } },
  };
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback(tx),
  };
  const service = new OrdersService(prisma);
  const result = await service.updateVendorStatus('seller-1', 'vendor-order-1', 'SHIPPED');
  assert.equal(result.status, 'SHIPPED');
  assert.equal(parentStatus, 'SHIPPED');
  assert.equal(notification.userId, 'customer-1');
  assert.equal(notification.href, '/orders/order-1');
  assert.match(notification.message, /NXM-1/);
});
