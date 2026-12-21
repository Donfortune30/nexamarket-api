const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');
const { VendorsService } = require('../dist/vendors/vendors.service');

test('seller dashboard excludes cancelled and refunded orders from gross paid sales', async () => {
  let aggregateArgs;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'APPROVED' }) },
    product: { count: async () => 0 },
    vendorOrder: {
      groupBy: async () => [],
      aggregate: async args => {
        aggregateArgs = args;
        return { _sum: { subtotal: '12500.00' }, _count: { _all: 2 } };
      },
    },
  };
  const result = await new VendorsService(prisma).getDashboard('seller-1');
  assert.deepEqual(aggregateArgs.where.order.status, { notIn: ['CANCELLED', 'REFUNDED'] });
  assert.deepEqual(aggregateArgs.where.order.payment, { is: { status: 'SUCCESS' } });
  assert.equal(result.paidOrders, 2);
  assert.equal(result.grossPaidOrderValue, 12500);
  assert.match(result.revenueNote, /not a payout or settlement balance/);
});

test('seller suspended after preflight cannot update fulfilment', async () => {
  let fulfilmentWrites = 0;
  const prisma = {
    vendor: {
      findFirst: async () => ({ id: 'vendor-1' }),
    },
    $transaction: async callback => callback({
      vendor: {
        findFirst: async args => {
          assert.deepEqual(args.where, { id: 'vendor-1', ownerId: 'seller-1', status: 'APPROVED' });
          return null;
        },
      },
      vendorOrder: {
        findFirst: async () => { throw new Error('Fulfilment must not be read after suspension is detected'); },
        updateMany: async () => { fulfilmentWrites++; return { count: 1 }; },
      },
      order: { update: async () => { fulfilmentWrites++; } },
      notification: { create: async () => { fulfilmentWrites++; } },
    }),
  };
  await assert.rejects(
    new OrdersService(prisma).updateVendorStatus('seller-1', 'vendor-order-1', 'PROCESSING'),
    error => error instanceof ForbiddenException && error.message.includes('no longer approved'),
  );
  assert.equal(fulfilmentWrites, 0);
});


test('rejected vendor can correct and resubmit application with an audit event', async () => {
  let updateArgs;
  let history;
  let notification;
  const updatedVendor = { id: 'vendor-1', name: 'Corrected Store', status: 'PENDING' };
  const tx = {
    vendor: {
      updateMany: async args => { updateArgs = args; return { count: 1 }; },
      findUniqueOrThrow: async () => updatedVendor,
    },
    vendorStatusHistory: { create: async args => { history = args.data; } },
    notification: { create: async args => { notification = args.data; } },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'REJECTED', name: 'Old Store' }) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, 'Serializable');
      return callback(tx);
    },
  };
  const result = await new VendorsService(prisma).resubmitRejectedApplication('seller-1', {
    storeName: ' Corrected Store ',
    description: '  Updated business details  ',
    businessType: 'Retail',
    businessAddress: '12 Market Road, Port Harcourt',
    contactPhone: '+2348012345678',
    contactEmail: ' SELLER@EXAMPLE.COM ',
  });
  assert.deepEqual(updateArgs.where, { id: 'vendor-1', ownerId: 'seller-1', status: 'REJECTED' });
  assert.equal(updateArgs.data.name, 'Corrected Store');
  assert.equal(updateArgs.data.description, 'Updated business details');
  assert.equal(updateArgs.data.contactEmail, 'seller@example.com');
  assert.equal(updateArgs.data.status, 'PENDING');
  assert.equal(updateArgs.data.reviewNote, null);
  assert.equal(history.fromStatus, 'REJECTED');
  assert.equal(history.toStatus, 'PENDING');
  assert.equal(history.changedById, 'seller-1');
  assert.equal(notification.userId, 'seller-1');
  assert.equal(notification.type, 'VENDOR_APPLICATION_RESUBMITTED');
  assert.equal(result.vendor.status, 'PENDING');
});

test('vendor cannot use application resubmission to edit a pending application', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING', owner: { emailVerifiedAt: new Date() }, businessVerification: { status: 'VERIFIED' } }) },
    $transaction: async () => { writes++; },
  };
  await assert.rejects(
    new VendorsService(prisma).resubmitRejectedApplication('seller-1', {
      storeName: 'Store', businessType: 'Retail', businessAddress: '12 Market Road, Port Harcourt',
      contactPhone: '+2348012345678', contactEmail: 'seller@example.com',
    }),
    error => error.status === 409,
  );
  assert.equal(writes, 0);
});


test('admin vendor applications search across store and owner fields with bounded pagination', async () => {
  let findArgs;
  let countArgs;
  const prisma = {
    vendor: {
      findMany: async args => { findArgs = args; return []; },
      count: async args => { countArgs = args; return 61; },
    },
    $transaction: async operations => Promise.all(operations),
  };
  const result = await new VendorsService(prisma).listApplications({
    status: 'PENDING', q: '  shop@example.com  ', page: '3', limit: '200',
  });
  assert.equal(findArgs.skip, 200);
  assert.equal(findArgs.take, 100);
  assert.equal(result.page, 3);
  assert.equal(result.limit, 100);
  assert.equal(result.total, 61);
  assert.equal(result.pages, 1);
  assert.deepEqual(countArgs.where, findArgs.where);
  assert.equal(findArgs.where.status, 'PENDING');
  assert.equal(findArgs.where.OR.length, 7);
  assert.deepEqual(findArgs.where.OR[4], {
    owner: { is: { email: { contains: 'shop@example.com', mode: 'insensitive' } } },
  });
});

test('admin vendor applications reject invalid status filters', async () => {
  const prisma = {
    vendor: { findMany: async () => { throw new Error('Query should not run'); }, count: async () => 0 },
    $transaction: async operations => Promise.all(operations),
  };
  await assert.rejects(
    new VendorsService(prisma).listApplications({ status: 'UNKNOWN' }),
    error => error.status === 400,
  );
});


test('admin approval and rejection notify seller with outcome and review guidance', async () => {
  for (const status of ['APPROVED', 'REJECTED']) {
    let notification;
    let history;
    const tx = {
      vendor: {
        updateMany: async () => ({ count: 1 }),
        findUniqueOrThrow: async () => ({
          id: 'vendor-1', name: 'Market Store', slug: 'market-store',
          status, reviewNote: 'Please update the business details.', ownerId: 'seller-1',
        }),
      },
      user: { update: async () => ({}) },
      vendorStatusHistory: { create: async args => { history = args.data; } },
      notification: { create: async args => { notification = args.data; } },
    };
    const prisma = {
      vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING', owner: { emailVerifiedAt: new Date() }, businessVerification: { status: 'VERIFIED' } }) },
      $transaction: async callback => callback(tx),
    };
    const result = await new VendorsService(prisma).review('admin-1', 'vendor-1', {
      status, reviewNote: 'Please update the business details.',
    });
    assert.equal(history.fromStatus, 'PENDING');
    assert.equal(history.toStatus, status);
    assert.equal(notification.userId, 'seller-1');
    assert.equal(notification.type, status === 'APPROVED' ? 'VENDOR_APPLICATION_APPROVED' : 'VENDOR_APPLICATION_REJECTED');
    assert.match(notification.message, status === 'APPROVED' ? /approved/ : /Please update the business details/);
    assert.equal(result.vendor.status, status);
  }
});
