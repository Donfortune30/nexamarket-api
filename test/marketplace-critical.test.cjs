const test = require('node:test');
const assert = require('node:assert/strict');
const { UnauthorizedException, ConflictException, ForbiddenException, NotFoundException } = require('@nestjs/common');
const { hash } = require('bcryptjs');
const { AuthService } = require('../dist/auth/auth.service');
const { OrdersService } = require('../dist/orders/orders.service');
const { VendorsService } = require('../dist/vendors/vendors.service');

const jwt = { signAsync: async () => 'signed-access-token' };
const config = { get: () => 'x'.repeat(48) };

test('vendor dashboard reports stock, fulfilment and confirmed paid order totals', async () => {
  const productCounts = [12, 9, 2, 1];
  let aggregateArgs;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { count: async () => productCounts.shift(), findMany: async () => [], review: undefined },
    orderItem: { groupBy: async () => [] },
    returnRequest: { count: async () => 0 },
    productReview: { aggregate: async () => ({ _avg: { rating: null }, _count: { _all: 0 } }) },
    vendorOrder: {
      count: async () => 0,
      groupBy: async () => [
        { status: 'PENDING', _count: { _all: 3 } },
        { status: 'PROCESSING', _count: { _all: 2 } },
        { status: 'SHIPPED', _count: { _all: 1 } },
        { status: 'DELIVERED', _count: { _all: 4 } },
      ],
      aggregate: async args => {
        aggregateArgs = args;
        return { _sum: { subtotal: '125000.50' }, _count: { _all: 5 } };
      },
      findMany: async () => [],
    },
  };
  const result = await new VendorsService(prisma).getDashboard('seller-1');
  assert.deepEqual(result.products, { total: 12, active: 9, lowStock: 2, outOfStock: 1 });
  assert.deepEqual(result.orders, { PENDING: 3, PROCESSING: 2, SHIPPED: 1, DELIVERED: 4, CANCELLED: 0 });
  assert.equal(result.paidOrders, 5);
  assert.equal(result.grossPaidOrderValue, 125000.5);
  assert.equal(result.currency, 'NGN');
  assert.equal(aggregateArgs.where.order.payment.is.status, 'SUCCESS');
  assert.match(result.revenueNote, /not a payout or settlement balance/i);
});

test('vendor dashboard refuses pending vendor applications', async () => {
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING' }) },
  };
  await assert.rejects(new VendorsService(prisma).getDashboard('seller-1'),
    error => error instanceof ForbiddenException);
});

test('vendor dashboard reports missing vendor account', async () => {
  const prisma = { vendor: { findUnique: async () => null } };
  await assert.rejects(new VendorsService(prisma).getDashboard('seller-1'),
    error => error instanceof NotFoundException);
});


test('admin can suspend an approved vendor with an audit record and notification', async () => {
  let updateArgs;
  let auditArgs;
  let notificationArgs;
  const tx = {
    vendor: {
      updateMany: async args => { updateArgs = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'vendor-1', name: 'Ada Store', slug: 'ada-store', status: 'SUSPENDED', reviewNote: 'Policy review', reviewedAt: new Date() }),
    },
    vendorStatusHistory: { create: async args => { auditArgs = args; } },
    notification: { create: async args => { notificationArgs = args; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', ownerId: 'seller-1', name: 'Ada Store', status: 'APPROVED' }) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
      return callback(tx);
    },
  };
  const result = await new VendorsService(prisma).changeStatus('admin-1', 'vendor-1', { status: 'SUSPENDED', reviewNote: 'Policy review' });
  assert.equal(result.vendor.status, 'SUSPENDED');
  assert.equal(updateArgs.where.status, 'APPROVED');
  assert.equal(updateArgs.data.status, 'SUSPENDED');
  assert.equal(auditArgs.data.fromStatus, 'APPROVED');
  assert.equal(auditArgs.data.toStatus, 'SUSPENDED');
  assert.equal(auditArgs.data.changedById, 'admin-1');
  assert.equal(notificationArgs.data.userId, 'seller-1');
  assert.equal(notificationArgs.data.type, 'VENDOR_SUSPENDED');
});

test('admin can reinstate a suspended vendor and preserve the reason in history', async () => {
  let auditArgs;
  let notificationArgs;
  const tx = {
    vendor: {
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'vendor-1', name: 'Ada Store', slug: 'ada-store', status: 'APPROVED', reviewNote: null, reviewedAt: new Date() }),
    },
    vendorStatusHistory: { create: async args => { auditArgs = args; } },
    notification: { create: async args => { notificationArgs = args; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', ownerId: 'seller-1', name: 'Ada Store', status: 'SUSPENDED' }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new VendorsService(prisma).changeStatus('admin-1', 'vendor-1', { status: 'APPROVED' });
  assert.equal(result.vendor.status, 'APPROVED');
  assert.equal(auditArgs.data.fromStatus, 'SUSPENDED');
  assert.equal(auditArgs.data.toStatus, 'APPROVED');
  assert.equal(notificationArgs.data.type, 'VENDOR_REINSTATED');
});

test('admin cannot suspend a pending vendor through the lifecycle endpoint', async () => {
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', ownerId: 'seller-1', name: 'Ada Store', status: 'PENDING' }) },
  };
  await assert.rejects(
    new VendorsService(prisma).changeStatus('admin-1', 'vendor-1', { status: 'SUSPENDED' }),
    error => error instanceof ConflictException,
  );
});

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
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  const result = await service.register({ email: '  BUYER@EXAMPLE.COM ', firstName: ' Ada ', lastName: ' Buyer ', password: 'Strong!Password123', acceptTerms: true, acceptPrivacy: true });
  assert.equal(created.email, 'buyer@example.com');
  assert.equal(created.firstName, 'Ada');
  assert.equal(created.role, 'CUSTOMER');
  assert.ok(created.termsAcceptedAt instanceof Date);
  assert.equal(created.termsVersion, 'v1');
  assert.ok(created.privacyAcceptedAt instanceof Date);
  assert.equal(created.privacyVersion, 'v1');
  assert.deepEqual(created.agreementAcceptances.create, [
    { agreementType: 'CUSTOMER_TERMS', version: 'v1' },
    { agreementType: 'PRIVACY_POLICY', version: 'v1' },
  ]);
  assert.notEqual(created.passwordHash, 'Strong!Password123');
  assert.equal(result.accessToken, 'signed-access-token');
  assert.equal(result.user.email, 'buyer@example.com');
});

test('registration refuses to create an account without both legal acceptances', async () => {
  let createCalled = false;
  const prisma = { user: {
    findUnique: async () => null,
    create: async () => { createCalled = true; throw new Error('must not create'); },
  } };
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  await assert.rejects(
    service.register({ email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer', password: 'Strong!Password123', acceptTerms: true, acceptPrivacy: false }),
    error => error instanceof ForbiddenException,
  );
  assert.equal(createCalled, false);
});

test('login rejects an incorrect password without disclosing account details', async () => {
  const passwordHash = await hash('Correct!Password123', 4);
  const prisma = { user: { findUnique: async () => ({
    id: 'customer-1', email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer',
    role: 'CUSTOMER', isActive: true, passwordHash,
  }) } };
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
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
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  const result = await service.login({ email: 'BUYER@example.com', password: 'Correct!Password123' });
  assert.equal(result.accessToken, 'signed-access-token');
  assert.equal(result.user.id, 'customer-1');
  assert.equal(Object.hasOwn(result.user, 'passwordHash'), false);
});


test('vendor order queue hides customer identity and delivery details until payment is verified', async () => {
  const address = { fullName: 'Ada Buyer', phone: '+2348000000000', addressLine1: '1 Market Road' };
  const rows = [
    { id: 'unpaid', order: { id: 'order-unpaid', payment: null, shippingAddress: address, customer: { firstName: 'Ada', lastName: 'Buyer' } }, items: [] },
    { id: 'pending-payment', order: { id: 'order-pending', payment: { status: 'PENDING' }, shippingAddress: address, customer: { firstName: 'Ada', lastName: 'Buyer' } }, items: [] },
    { id: 'paid', order: { id: 'order-paid', payment: { status: 'SUCCESS' }, shippingAddress: address, customer: { firstName: 'Ada', lastName: 'Buyer' } }, items: [] },
  ];
  const prisma = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: { findMany: async () => rows },
  };
  const result = await new OrdersService(prisma).listForVendor('seller-1');
  assert.equal(result.total, 3);
  assert.equal(result.items[0].order.shippingAddress, null);
  assert.equal(result.items[0].order.customer, null);
  assert.equal(result.items[1].order.shippingAddress, null);
  assert.equal(result.items[1].order.customer, null);
  assert.deepEqual(result.items[2].order.shippingAddress, address);
  assert.deepEqual(result.items[2].order.customer, { firstName: 'Ada', lastName: 'Buyer' });
});

test('seller fulfilment cannot start before payment is confirmed', async () => {
  let updateCalled = false;
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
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

test('seller processing does not decrement stock a second time after checkout reservation', async () => {
  let statusWrite;
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PENDING',
        items: [{ productId: 'product-1', quantity: 2 }, { productId: 'product-2', quantity: 1 }],
        order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', payment: { status: 'SUCCESS' } },
      }),
      updateMany: async args => { statusWrite = args; return { count: 1 }; },
      findMany: async () => [{ status: 'PROCESSING' }],
      findUniqueOrThrow: async () => ({ id: 'vendor-order-1', status: 'PROCESSING' }),
    },
    vendorOrderStatusHistory: { create: async () => ({}) },
    order: { updateMany: async () => ({ count: 1 }) },
    notification: { create: async () => {} },
  };
  const result = await new OrdersService({
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback(tx),
  }).updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING');
  assert.equal(result.status, 'PROCESSING');
  assert.equal(statusWrite.data.status, 'PROCESSING');
});

test('seller processing relies on the checkout reservation and does not re-check or decrement stock', async () => {
  let statusWrite = false;
  let stockAttempts = 0;
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PENDING',
        items: [{ productId: 'product-1', quantity: 3 }],
        order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', payment: { status: 'SUCCESS' } },
      }),
      updateMany: async () => { statusWrite = true; return { count: 1 }; },
      findMany: async () => [{ status: 'PROCESSING' }],
      findUniqueOrThrow: async () => ({ id: 'vendor-order-1', status: 'PROCESSING' }),
    },
    product: { updateMany: async () => { stockAttempts += 1; return { count: 0 }; } },
    vendorOrderStatusHistory: { create: async () => ({}) },
    order: { updateMany: async () => ({ count: 1 }) },
    notification: { create: async () => {} },
  };
  const service = new OrdersService({
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    $transaction: async callback => callback(tx),
  });
  const result = await service.updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING');
  assert.equal(result.status, 'PROCESSING');
  assert.equal(stockAttempts, 0);
  assert.equal(statusWrite, true);
});

test('seller can advance a paid order and the customer receives a status notification', async () => {
  let parentStatus;
  let notification;
  const tx = {
    vendor: { findFirst: async () => ({ id: 'vendor-1' }) },
    vendorOrder: {
      findFirst: async () => ({
        id: 'vendor-order-1', orderId: 'order-1', status: 'PROCESSING',
        order: { id: 'order-1', orderNumber: 'NXM-1', customerId: 'customer-1', payment: { status: 'SUCCESS' } },
      }),
      updateMany: async () => ({ count: 1 }),
      findMany: async () => [{ status: 'SHIPPED' }],
      findUniqueOrThrow: async () => ({ id: 'vendor-order-1', status: 'SHIPPED' }),
    },
    vendorOrderStatusHistory: { create: async () => ({}) },
    order: { updateMany: async ({ data }) => { parentStatus = data.status; return { count: 1 }; } },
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
      return { sub: 'customer-1', role: UserRole.CUSTOMER, sid: 'session-1', ver: 0 };
    },
  }, reflector, {
    user: { findUnique: async ({ where }) => ({
      id: where.id, role: UserRole.CUSTOMER, isActive: true,
    }) },
    authSession: { findFirst: async () => ({ id: 'session-1' }) },
  });
  await assert.rejects(guard.canActivate(executionContext(undefined)),
    error => error instanceof UnauthorizedException);
  const context = executionContext(undefined, 'Bearer valid-token');
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(context.request.user, { id: 'customer-1', role: UserRole.CUSTOMER, sid: 'session-1' });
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
  assert.equal(listArgs.where.status, ProductStatus.ACTIVE);
  assert.deepEqual(listArgs.where.vendor, { status: VendorStatus.APPROVED });
  assert.equal(listArgs.where.AND[0].OR[0].publishAt, null);
  assert.ok(listArgs.where.AND[0].OR[1].publishAt.lte instanceof Date);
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
  assert.equal(lookup.where.id, 'hidden-product');
  assert.equal(lookup.where.status, ProductStatus.ACTIVE);
  assert.deepEqual(lookup.where.vendor, { status: VendorStatus.APPROVED });
  assert.equal(lookup.where.OR[0].publishAt, null);
  assert.ok(lookup.where.OR[1].publishAt.lte instanceof Date);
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


const { BadRequestException } = require('@nestjs/common');
const { Prisma, OrderStatus, ProductStatus: OrderProductStatus, VendorStatus: OrderVendorStatus } = require('@prisma/client');

function orderAddress() {
  return {
    fullName: 'Ada Buyer', phone: '+2348000000000', addressLine1: '1 Market Road',
    city: 'Lagos', state: 'Lagos', country: 'Nigeria',
  };
}

test('order creation groups cart lines by seller, snapshots NGN prices and clears the cart atomically', async () => {
  const priceA = new Prisma.Decimal('1250.50');
  const priceB = new Prisma.Decimal('300');
  const txCalls = [];
  let stockMovements = [];
  let createdOrder;
  let createdVendorOrders = [];
  let createdItems = [];
  let createdPayment;
  let clearedCart = false;
  const cart = {
    id: 'cart-1',
    items: [
      { productId: 'p1', quantity: 2, product: { id: 'p1', name: 'Item A', status: OrderProductStatus.ACTIVE, stock: 5, price: priceA, vendorId: 'v1', vendor: { id: 'v1', name: 'Seller A', status: OrderVendorStatus.APPROVED } } },
      { productId: 'p2', quantity: 1, product: { id: 'p2', name: 'Item B', status: OrderProductStatus.ACTIVE, stock: 2, price: priceB, vendorId: 'v2', vendor: { id: 'v2', name: 'Seller B', status: OrderVendorStatus.APPROVED } } },
    ],
  };
  const tx = {
    user: { findFirst: async args => { txCalls.push(['user', args]); return { id: 'customer-1' }; } },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
    cart: { findUnique: async args => { txCalls.push(['cart', args]); return cart; } },
    shippingRate: { findFirst: async () => ({ fee: new Prisma.Decimal('100.00') }) },
    flashSaleItem: {
      findFirst: async ({ where }) => where.productId === 'p1'
        ? { id: 'sale-item-1', salePrice: new Prisma.Decimal('1000.00'), quantityLimit: 3, soldQuantity: 0 }
        : null,
      updateMany: async args => { txCalls.push(['reserve-flash-sale', args.where, args.data]); return { count: 1 }; },
    },
    product: { updateMany: async ({ where, data }) => { txCalls.push(['reserve', where, data]); return { count: 1 }; } },
    order: { create: async ({ data }) => { createdOrder = data; return { id: 'order-created' }; }, findUniqueOrThrow: async () => ({ id: 'order-created', ...createdOrder }) },
    payment: { create: async ({ data }) => { createdPayment = data; } },
    inventoryStockMovement: { createMany: async ({ data }) => { stockMovements.push(...data); } },
    vendorOrder: { create: async ({ data }) => { createdVendorOrders.push(data); return { id: 'vo-' + createdVendorOrders.length }; } },
    orderItem: { createMany: async ({ data }) => { createdItems.push(...data); } },
    cartItem: { deleteMany: async args => { clearedCart = true; txCalls.push(['clear', args]); return { count: 2 }; } },
  };
  const prisma = {
    order: { findUnique: async () => null },
    $transaction: async (callback, options) => { assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable); return callback(tx); },
  };
  const service = new OrdersService(prisma);
  const result = await service.create('customer-1', 'request-key-1', { shippingAddress: orderAddress() });
  assert.equal(result.currency, 'NGN');
  assert.equal(createdOrder.currency, 'NGN');
  assert.equal(createdOrder.subtotal.toString(), '2300');
  assert.equal(createdOrder.deliveryFee.toString(), '100');
  assert.equal(createdOrder.total.toString(), '2400');
  assert.equal(createdVendorOrders.length, 2);
  assert.equal(createdVendorOrders.find(item => item.vendorId === 'v1').subtotal.toString(), '2000');
  assert.equal(createdItems.length, 2);
  assert.equal(createdItems.find(item => item.productId === 'p1').lineTotal.toString(), '2000');
  assert.equal(createdItems.find(item => item.productId === 'p1').unitPrice.toString(), '1000');
  assert.equal(createdItems.find(item => item.productId === 'p1').flashSaleItemId, 'sale-item-1');
  assert.equal(createdItems.find(item => item.productId === 'p2').flashSaleItemId, null);
  assert.ok(txCalls.some(call => call[0] === 'reserve-flash-sale' && call[2].soldQuantity.increment === 2));
  assert.equal(createdOrder.idempotencyKey, 'customer-1:request-key-1');
  assert.equal(createdPayment.provider, 'PAYSTACK');
  assert.equal(createdPayment.status, 'PENDING');
  assert.equal(createdPayment.amount.toString(), '2400');
  assert.equal(createdPayment.idempotencyKey, 'checkout:customer-1:request-key-1');
  assert.equal(stockMovements.length, 2);
  assert.deepEqual(stockMovements.map(m => [m.productId, m.movementType, m.quantityDelta]), [
    ['p1', 'STOCK_RESERVED', -2], ['p2', 'STOCK_RESERVED', -1],
  ]);
  assert.equal(clearedCart, true);
});

test('order creation rejects unavailable products before creating an order', async () => {
  let orderCreateCalled = false;
  const tx = {
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
    cart: { findUnique: async () => ({ id: 'cart-1', items: [
      { productId: 'draft', quantity: 1, product: { id: 'draft', name: 'Draft item', status: OrderProductStatus.DRAFT, stock: 5, price: new Prisma.Decimal(100), vendorId: 'v1', vendor: { status: OrderVendorStatus.APPROVED } } },
    ] }) },
    order: { create: async () => { orderCreateCalled = true; } },
  };
  const prisma = { order: { findUnique: async () => null }, $transaction: async callback => callback(tx) };
  const service = new OrdersService(prisma);
  await assert.rejects(service.create('customer-1', 'request-key-2', { shippingAddress: orderAddress() }),
    error => error instanceof ConflictException && error.message.includes('no longer available'));
  assert.equal(orderCreateCalled, false);
});

test('order creation rejects an empty cart without creating an order', async () => {
  let orderCreateCalled = false;
  const tx = {
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
    cart: { findUnique: async () => ({ id: 'cart-1', items: [] }) },
    order: { create: async () => { orderCreateCalled = true; } },
  };
  const prisma = { order: { findUnique: async () => null }, $transaction: async callback => callback(tx) };
  const service = new OrdersService(prisma);
  await assert.rejects(service.create('customer-1', 'request-key-3', { shippingAddress: orderAddress() }),
    error => error instanceof BadRequestException && error.message.includes('cart is empty'));
  assert.equal(orderCreateCalled, false);
});

test('order creation returns an existing customer-scoped idempotent request without creating duplicates', async () => {
  const existing = { id: 'existing-order', customerId: 'customer-1', currency: 'NGN' };
  let transactionCalled = false;
  let lookup;
  const prisma = {
    order: { findUnique: async args => { lookup = args; return existing; } },
    $transaction: async () => { transactionCalled = true; },
  };
  const service = new OrdersService(prisma);
  const result = await service.create('customer-1', 'same-key', { shippingAddress: orderAddress() });
  assert.deepEqual(lookup.where, { idempotencyKey: 'customer-1:same-key' });
  assert.equal(result, existing);
  assert.equal(transactionCalled, false);
});


test('customer profile returns saved shopping preferences without exposing credentials', async () => {
  let lookup;
  const prisma = {
    user: {
      findUnique: async args => {
        lookup = args;
        return {
          id: 'customer-1', email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer',
          role: 'CUSTOMER', isActive: true, emailVerifiedAt: null,
          preferredLanguage: 'yo', preferredCurrency: 'GBP',
        };
      },
    },
  };
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  const profile = await service.getProfile('customer-1');
  assert.equal(lookup.where.id, 'customer-1');
  assert.equal(profile.preferredLanguage, 'yo');
  assert.equal(profile.preferredCurrency, 'GBP');
  assert.equal(Object.hasOwn(profile, 'passwordHash'), false);
});

test('customer can update only their own supported shopping preferences', async () => {
  let update;
  const prisma = {
    user: {
      update: async args => {
        update = args;
        return {
          id: 'customer-1', email: 'buyer@example.com',
          preferredLanguage: 'fr', preferredCurrency: 'EUR',
        };
      },
    },
  };
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  const result = await service.updatePreferences('customer-1', { language: 'fr', currency: 'EUR' });
  assert.deepEqual(update.where, { id: 'customer-1' });
  assert.deepEqual(update.data, { preferredLanguage: 'fr', preferredCurrency: 'EUR' });
  assert.equal(result.preferredLanguage, 'fr');
  assert.equal(result.preferredCurrency, 'EUR');
});

test('empty preference updates do not write to the database', async () => {
  let writes = 0;
  const prisma = {
    user: {
      update: async () => { writes += 1; },
      findUnique: async () => ({
        id: 'customer-1', email: 'buyer@example.com', firstName: 'Ada', lastName: 'Buyer',
        role: 'CUSTOMER', isActive: true, emailVerifiedAt: null,
        preferredLanguage: 'en', preferredCurrency: 'NGN',
      }),
    },
  };
  const service = new AuthService(prisma, jwt, config, { create: async () => ({ accessToken: 'signed-access-token', refreshToken: 'signed-refresh-token' }) }, { record: async () => {} }, { beginLogin: async () => ({}) }, { validateForRegistration: async () => {} });
  const result = await service.updatePreferences('customer-1', {});
  assert.equal(writes, 0);
  assert.equal(result.preferredLanguage, 'en');
});

const { ProductsService: ReviewProductsService } = require('../dist/products/products.service');

test('public product reviews return aggregate rating and omit reviewer personal data', async () => {
  const txCalls = [];
  const prisma = {
    product: { findFirst: async () => ({ id: 'product-1', vendor: { ownerId: 'seller-1' } }) },
    productReview: {
      findMany: async args => { txCalls.push(args); return [{ id: 'review-1', rating: 5, user: { firstName: 'Ada' } }]; },
      aggregate: async () => ({ _avg: { rating: 4.5 }, _count: { _all: 2 } }),
    },
    $transaction: async operations => Promise.all(operations),
  };
  const service = new ReviewProductsService(prisma);
  const result = await service.listPublicReviews('product-1');
  assert.equal(result.total, 2);
  assert.equal(result.averageRating, 4.5);
  assert.equal(result.items.length, 1);
  assert.equal(txCalls[0].take, 50);
  assert.equal(Object.hasOwn(result.items[0].user, 'email'), false);
});

test('customer review upsert marks verified purchases only after delivery', async () => {
  let saved;
  let purchaseQuery;
  const prisma = {
    product: { findFirst: async () => ({ id: 'product-1', vendor: { ownerId: 'seller-1' } }) },
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    orderItem: { findFirst: async args => { purchaseQuery = args; return { id: 'delivered-line' }; } },
    productReview: { upsert: async args => { saved = args; return { id: 'review-1', verifiedPurchase: args.create.verifiedPurchase }; } },
  };
  const service = new ReviewProductsService(prisma);
  const result = await service.saveReview('customer-1', 'product-1', { rating: 5, title: ' Great quality ', comment: ' Exactly as described. ' });
  assert.equal(result.verifiedPurchase, true);
  assert.equal(saved.create.title, 'Great quality');
  assert.equal(saved.create.comment, 'Exactly as described.');
  assert.deepEqual(saved.where.productId_userId, { productId: 'product-1', userId: 'customer-1' });
  assert.equal(purchaseQuery.where.order.customerId, 'customer-1');
});

test('product review writes are rejected for inactive or unavailable catalogue products', async () => {
  let upsertCalled = false;
  const prisma = {
    product: { findFirst: async () => null },
    user: { findFirst: async () => ({ id: 'customer-1' }) },
    orderItem: { findFirst: async () => null },
    productReview: { upsert: async () => { upsertCalled = true; } },
  };
  const service = new ReviewProductsService(prisma);
  await assert.rejects(service.saveReview('customer-1', 'hidden-product', { rating: 4 }), error => error instanceof NotFoundException);
  assert.equal(upsertCalled, false);
});


test('customer can cancel an unpaid pending order and all seller fulfilment groups atomically', async () => {
  const txCalls = [];
  let orderUpdate;
  let vendorUpdate;
  let notification;
  const stockMovements = [];
  const cancelled = { id: 'order-1', status: 'CANCELLED' };
  const tx = {
    order: {
      findFirst: async () => ({
        id: 'order-1', orderNumber: 'NXM-1', status: OrderStatus.PENDING, payment: null,
        vendorOrders: [
          { id: 'vendor-order-1', status: 'PENDING', items: [{ productId: 'p1', quantity: 2, flashSaleItemId: 'sale-item-1' }] },
          { id: 'vendor-order-2', status: 'PENDING', items: [{ productId: 'p2', quantity: 1, flashSaleItemId: null }] },
        ],
      }),
      updateMany: async args => { orderUpdate = args; return { count: 1 }; },
      findUniqueOrThrow: async () => cancelled,
    },
    vendorOrder: { updateMany: async args => { vendorUpdate = args; return { count: 2 }; } },
    product: { update: async args => {
      txCalls.push(['restore', args]);
      return { stock: args.data.stock.increment + (args.where.id === 'p1' ? 5 : 4), vendorId: args.where.id === 'p1' ? 'v1' : 'v2' };
    } },
    inventoryStockMovement: { create: async ({ data }) => { stockMovements.push(data); } },
    flashSaleItem: { updateMany: async args => { txCalls.push(['release-flash-sale', args]); return { count: 1 }; } },
    notification: { create: async args => { notification = args.data; } },
  };
  const prisma = { $transaction: async (callback, options) => {
    assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
    return callback(tx);
  } };
  const service = new OrdersService(prisma);
  const result = await service.cancelPendingOrder('customer-1', 'order-1');
  assert.equal(result.status, 'CANCELLED');
  assert.deepEqual(orderUpdate.where, { id: 'order-1', customerId: 'customer-1', status: OrderStatus.PENDING, payment: { is: null } });
  assert.equal(orderUpdate.data.status, OrderStatus.CANCELLED);
  assert.equal(vendorUpdate.data.status, 'CANCELLED');
  assert.deepEqual(stockMovements.map(m => [m.productId, m.movementType, m.quantityDelta]), [
    ['p1', 'RESERVATION_RELEASED', 2], ['p2', 'RESERVATION_RELEASED', 1],
  ]);
  assert.ok(txCalls.some(call => call[0] === 'release-flash-sale' && call[1].where.id === 'sale-item-1' && call[1].data.soldQuantity.decrement === 2));
  assert.equal(notification.userId, 'customer-1');
  assert.match(notification.message, /NXM-1/);
});

test('customer cancellation refuses paid or payment-recorded orders without claiming a refund', async () => {
  let writes = 0;
  const tx = {
    order: { findFirst: async () => ({
      id: 'order-2', orderNumber: 'NXM-2', status: OrderStatus.PENDING,
      payment: { status: 'SUCCESS' }, vendorOrders: [{ id: 'vendor-order-3', status: 'PENDING' }],
    }), updateMany: async () => { writes += 1; return { count: 1 }; } },
    vendorOrder: { updateMany: async () => { writes += 1; return { count: 1 }; } },
    notification: { create: async () => { writes += 1; } },
  };
  const service = new OrdersService({ $transaction: async callback => callback(tx) });
  await assert.rejects(service.cancelPendingOrder('customer-1', 'order-2'),
    error => error instanceof ConflictException && error.message.includes('payment record'));
  assert.equal(writes, 0);
});

test('cancellation atomically refuses Paystack or bank-transfer references reserved after its initial read', async t => {
  for (const provider of ['PAYSTACK', 'BANK_TRANSFER']) {
    await t.test(provider, async () => {
      let updateWhere;
      const payment = { status: 'PENDING', provider, providerRef: null, transferReference: null };
      const tx = {
        order: {
          findFirst: async () => ({
            id: 'order-race', orderNumber: 'NXM-RACE', status: OrderStatus.PENDING,
            payment, vendorOrders: [{ id: 'vendor-race', status: 'PENDING', items: [{ productId: 'p1', quantity: 1 }] }],
          }),
          updateMany: async args => { updateWhere = args.where; return { count: 0 }; },
        },
        vendorOrder: { updateMany: async () => { throw new Error('must not cancel fulfilment'); } },
        product: { update: async () => { throw new Error('must not release reserved stock'); } },
        notification: { create: async () => { throw new Error('must not notify cancellation'); } },
      };
      const service = new OrdersService({ $transaction: async callback => callback(tx) });
      await assert.rejects(service.cancelPendingOrder('customer-1', 'order-race'),
        error => error instanceof ConflictException && error.message.includes('changed while cancellation'));
      const paymentGuard = updateWhere.payment.is;
      assert.equal(paymentGuard.provider, provider);
      if (provider === 'PAYSTACK') assert.equal(paymentGuard.providerRef, null);
      else assert.equal(paymentGuard.transferReference, null);
    });
  }
});

test("customer cannot cancel another customer's order", async () => {
  const service = new OrdersService({
    $transaction: async callback => callback({ order: { findFirst: async () => null } }),
  });
  await assert.rejects(service.cancelPendingOrder('customer-a', 'order-owned-by-b'),
    error => error instanceof NotFoundException);
});


test('checkout rejects a saved address that does not belong to the customer', async () => {
  let addressLookup;
  let cartLookup = false;
  const tx = {
    user: { findFirst: async () => ({ id: 'customer-a' }) },
    storeSettings: { findUnique: async () => ({ platformCommissionPercent: 2.5 }) },
    customerAddress: { findFirst: async args => { addressLookup = args; return null; } },
    cart: { findUnique: async () => { cartLookup = true; return null; } },
  };
  const service = new OrdersService({
    order: { findUnique: async () => null },
    $transaction: async callback => callback(tx),
  });
  const shippingAddress = {
    fullName: 'Buyer', phone: '08000000000', addressLine1: '1 Market Road',
    city: 'Port Harcourt', state: 'Rivers', country: 'Nigeria',
  };
  await assert.rejects(
    service.create('customer-a', 'checkout-key-1', { addressId: 'address-owned-by-b', shippingAddress }),
    error => error instanceof NotFoundException && error.message.includes('selected delivery address'),
  );
  assert.deepEqual(addressLookup, { where: { id: 'address-owned-by-b', userId: 'customer-a' } });
  assert.equal(cartLookup, false);
});

test('vendor application records the accepted seller agreement version atomically', async () => {
  let vendorData;
  let acceptanceData;
  const prisma = {
    vendor: { findUnique: async () => null },
    $transaction: async callback => callback({
      vendor: { create: async ({ data }) => { vendorData = data; return { id: 'vendor-1', name: data.name, slug: data.slug, status: data.status, createdAt: new Date() }; } },
      marketplaceAgreementAcceptance: { create: async ({ data }) => { acceptanceData = data; return data; } },
    }),
  };
  const service = new VendorsService(prisma);
  await service.apply('seller-1', { storeName: 'Ada Store', businessType: 'Retail', businessAddress: '12 Market Road, Port Harcourt', contactPhone: '+2348012345678', contactEmail: 'seller@example.com', acceptTerms: true });
  assert.ok(vendorData.termsAcceptedAt instanceof Date);
  assert.equal(vendorData.termsVersion, 'v1');
  assert.deepEqual(acceptanceData, { userId: 'seller-1', agreementType: 'VENDOR_AGREEMENT', version: 'v1' });
});
