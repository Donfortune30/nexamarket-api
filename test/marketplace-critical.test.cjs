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


const { ForbiddenException, NotFoundException } = require('@nestjs/common');
const { RolesGuard } = require('../dist/auth/guards/roles.guard');
const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');
const { ProductsService } = require('../dist/products/products.service');
const { CartService } = require('../dist/cart/cart.service');
const { UserRole, ProductStatus, VendorStatus } = require('@prisma/client');

function executionContext(user, authorization = undefined) {
  const request = { user, headers: { authorization } };
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => request }),
    request,
  };
}

test('role guard rejects customers on seller/admin routes and allows the required role', () => {
  const reflector = { getAllAndOverride: () => [UserRole.ADMIN] };
  const guard = new RolesGuard(reflector);
  assert.throws(() => guard.canActivate(executionContext({ id: 'customer-1', role: UserRole.CUSTOMER })),
    error => error instanceof ForbiddenException);
  assert.equal(guard.canActivate(executionContext({ id: 'admin-1', role: UserRole.ADMIN })), true);
});

test('JWT guard rejects missing bearer credentials and attaches verified identity', async () => {
  const reflector = { getAllAndOverride: () => false };
  const guard = new JwtAuthGuard({
    verifyAsync: async token => {
      assert.equal(token, 'valid-token');
      return { sub: 'customer-1', role: UserRole.CUSTOMER };
    },
  }, reflector);
  await assert.rejects(guard.canActivate(executionContext(undefined)),
    error => error instanceof UnauthorizedException);
  const context = executionContext(undefined, 'Bearer valid-token');
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(context.request.user, { id: 'customer-1', role: UserRole.CUSTOMER });
});

test('public product catalogue is restricted to active products from approved vendors', async () => {
  let listArgs;
  const prisma = {
    product: {
      findMany: args => { listArgs = args; return Promise.resolve([]); },
      count: () => Promise.resolve(0),
    },
    $transaction: operations => Promise.all(operations),
  };
  const service = new ProductsService(prisma);
  const result = await service.listPublic({ limit: '8' });
  assert.deepEqual(listArgs.where, {
    status: ProductStatus.ACTIVE,
    vendor: { status: VendorStatus.APPROVED },
  });
  assert.equal(result.total, 0);
});

test('public product detail never returns a draft or unapproved seller product', async () => {
  let lookup;
  const prisma = {
    product: {
      findFirst: async args => { lookup = args; return null; },
    },
  };
  const service = new ProductsService(prisma);
  await assert.rejects(service.getPublicById('hidden-product'),
    error => error instanceof NotFoundException);
  assert.deepEqual(lookup.where, {
    id: 'hidden-product',
    status: ProductStatus.ACTIVE,
    vendor: { status: VendorStatus.APPROVED },
  });
});

test('customer order detail is scoped to the authenticated customer', async () => {
  let lookup;
  const prisma = {
    order: {
      findFirst: async args => { lookup = args; return null; },
    },
  };
  const service = new OrdersService(prisma);
  await assert.rejects(service.getForCustomer('customer-a', 'order-owned-by-b'),
    error => error instanceof NotFoundException);
  assert.deepEqual(lookup.where, { id: 'order-owned-by-b', customerId: 'customer-a' });
});

test('cart reads are scoped to the authenticated account and hide unavailable products', async () => {
  let lookup;
  const prisma = {
    cart: {
      upsert: async args => {
        lookup = args;
        return {
          items: [
            {
              productId: 'active-product', quantity: 1,
              product: {
                id: 'active-product', status: ProductStatus.ACTIVE, stock: 3,
                price: { mul: quantity => quantity },
                vendor: { status: VendorStatus.APPROVED },
              },
            },
            {
              productId: 'draft-product', quantity: 1,
              product: {
                id: 'draft-product', status: ProductStatus.DRAFT, stock: 3,
                price: { mul: quantity => quantity },
                vendor: { status: VendorStatus.APPROVED },
              },
            },
          ],
        };
      },
    },
  };
  const service = new CartService(prisma);
  const result = await service.get('customer-a');
  assert.equal(lookup.where.userId, 'customer-a');
  assert.deepEqual(result.items.map(item => item.productId), ['active-product']);
});
