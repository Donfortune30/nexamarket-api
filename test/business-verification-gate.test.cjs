const test = require('node:test');
const assert = require('node:assert/strict');
const { ConflictException } = require('@nestjs/common');
const { VendorsService } = require('../dist/vendors/vendors.service');

test('seller approval is blocked until the account email is verified', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING', owner: { emailVerifiedAt: null }, businessVerification: { status: 'VERIFIED' } }) },
    $transaction: async () => { writes++; },
  };
  await assert.rejects(
    new VendorsService(prisma).review('admin-1', 'vendor-1', { status: 'APPROVED' }),
    error => error instanceof ConflictException && /verify their email/.test(error.message),
  );
  assert.equal(writes, 0);
});

test('seller approval is blocked until CAC business evidence is verified', async () => {
  let writes = 0;
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING', owner: { emailVerifiedAt: new Date() }, businessVerification: { status: 'PENDING' } }) },
    $transaction: async () => { writes++; },
  };
  await assert.rejects(
    new VendorsService(prisma).review('admin-1', 'vendor-1', { status: 'APPROVED' }),
    error => error instanceof ConflictException && /CAC business verification/.test(error.message),
  );
  assert.equal(writes, 0);
});

test('seller rejection remains available without verified CAC evidence', async () => {
  let history;
  const tx = {
    vendor: {
      updateMany: async () => ({ count: 1 }),
      findUniqueOrThrow: async () => ({ id: 'vendor-1', name: 'Store', slug: 'store', status: 'REJECTED', ownerId: 'seller-1' }),
    },
    vendorStatusHistory: { create: async args => { history = args.data; } },
    notification: { create: async () => ({}) },
  };
  const prisma = {
    vendor: { findUnique: async () => ({ id: 'vendor-1', status: 'PENDING', owner: { emailVerifiedAt: null }, businessVerification: null }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new VendorsService(prisma).review('admin-1', 'vendor-1', { status: 'REJECTED', reviewNote: 'Incomplete application' });
  assert.equal(result.vendor.status, 'REJECTED');
  assert.equal(history.toStatus, 'REJECTED');
});
