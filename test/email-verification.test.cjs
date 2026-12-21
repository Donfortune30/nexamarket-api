const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, NotFoundException } = require('@nestjs/common');
const { EmailVerificationService } = require('../dist/auth/email-verification.service');

test('seller email verification request is queued without calling an email provider', async () => {
  let updated = null;
  const prisma = {
    user: {
      findUnique: async () => ({ id: 'user-1', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: null }),
      update: async args => { updated = args.data; },
    },
  };
  const service = new EmailVerificationService(prisma, { get: () => 'x'.repeat(40) });
  const result = await service.request('user-1');
  assert.equal(result.queued, true);
  assert.ok(updated.emailVerificationRequestedAt instanceof Date);
});

test('admin issues a one-time hashed code and seller consumes it once', async () => {
  let stored;
  let verified = 0;
  const prisma = {
    user: {
      findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, emailVerificationRequestedAt: new Date(), isActive: true }),
      updateMany: async () => { verified++; return { count: 1 }; },
    },
    emailVerificationToken: {
      deleteMany: async () => ({ count: 0 }),
      create: async args => { stored = args.data; },
      findFirst: async () => ({ id: 'token-1', userId: 'user-1', tokenHash: stored.tokenHash, expiresAt: new Date(Date.now() + 60_000), consumedAt: null, attempts: 0 }),
      updateMany: async () => ({ count: 1 }),
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: async operation => {
      if (Array.isArray(operation)) return Promise.all(operation);
      return operation({
        emailVerificationToken: { updateMany: async () => ({ count: 1 }), deleteMany: async () => ({ count: 0 }) },
        user: { updateMany: async () => { verified++; return { count: 1 }; } },
      });
    },
  };
  const config = { get: () => 'x'.repeat(40) };
  const service = new EmailVerificationService(prisma, config);
  const issued = await service.issueCode('user-1');
  assert.match(issued.code, /^\d{6}$/);
  assert.equal(stored.tokenHash.length, 64);
  assert.notEqual(stored.tokenHash, issued.code);
  assert.equal(stored.attempts, 0);
  await service.confirm('user-1', issued.code);
  assert.equal(verified, 1);
});

test('email verification rejects malformed and expired codes', async () => {
  const prisma = {
    emailVerificationToken: {
      findFirst: async () => ({ id: 'token-1', userId: 'user-1', tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() - 1000), consumedAt: null, attempts: 0 }),
    },
  };
  const service = new EmailVerificationService(prisma, { get: () => 'x'.repeat(40) });
  await assert.rejects(service.confirm('123'), error => error instanceof BadRequestException);
  await assert.rejects(service.confirm('123456'), error => error instanceof BadRequestException);
});

test('admin cannot issue a code without a seller request', async () => {
  const prisma = { user: { findUnique: async () => null } };
  const service = new EmailVerificationService(prisma, { get: () => 'x'.repeat(40) });
  await assert.rejects(service.issueCode('missing'), error => error instanceof NotFoundException);
});
