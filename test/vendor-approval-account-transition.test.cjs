const test = require('node:test');
const assert = require('node:assert/strict');
const { VendorsService } = require('../dist/vendors/vendors.service');

test('approving a vendor atomically promotes the same customer account without deleting customer history', async () => {
  const calls = { vendorUpdate: null, userUpdate: null, history: null, notification: null, transaction: false };
  const tx = {
    vendor: {
      updateMany: async args => { calls.vendorUpdate = args; return { count: 1 }; },
      findUniqueOrThrow: async () => ({
        id: 'vendor-1', name: 'Example Store', slug: 'example-store',
        status: 'APPROVED', reviewNote: null, reviewedAt: new Date(),
        ownerId: 'customer-1',
      }),
    },
    user: {
      update: async args => { calls.userUpdate = args; return { id: 'customer-1', role: 'VENDOR' }; },
    },
    vendorStatusHistory: {
      create: async args => { calls.history = args.data; return args.data; },
    },
    notification: {
      create: async args => { calls.notification = args.data; return args.data; },
    },
  };
  const prisma = {
    vendor: {
      findUnique: async () => ({
        id: 'vendor-1',
        status: 'PENDING',
        owner: { emailVerifiedAt: new Date() },
        businessVerification: { status: 'VERIFIED' },
      }),
    },
    $transaction: async callback => {
      calls.transaction = true;
      return callback(tx);
    },
  };

  const result = await new VendorsService(prisma).review(
    'admin-1',
    'vendor-1',
    { status: 'APPROVED' },
  );

  assert.equal(calls.transaction, true);
  assert.deepEqual(calls.vendorUpdate.where, { id: 'vendor-1', status: 'PENDING' });
  assert.equal(calls.vendorUpdate.data.status, 'APPROVED');
  assert.deepEqual(calls.userUpdate.where, { id: 'customer-1' });
  assert.deepEqual(calls.userUpdate.data, { role: 'VENDOR' });
  assert.equal(calls.history.fromStatus, 'PENDING');
  assert.equal(calls.history.toStatus, 'APPROVED');
  assert.equal(calls.notification.type, 'VENDOR_APPLICATION_APPROVED');
  assert.equal(calls.notification.href, '/vendor');
  assert.equal(result.vendor.ownerId, 'customer-1');
  assert.equal(result.vendor.status, 'APPROVED');
  // The transition updates the existing user role; it must not delete the user,
  // their orders, or other customer-owned history.
  assert.equal(typeof tx.user.delete, 'undefined');
});
