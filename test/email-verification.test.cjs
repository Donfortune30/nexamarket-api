const test = require('node:test');
const assert = require('node:assert/strict');
const { ServiceUnavailableException, BadRequestException } = require('@nestjs/common');
const { EmailVerificationService } = require('../dist/auth/email-verification.service');

test('email verification fails closed when delivery credentials are absent', async () => {
  let writes = 0;
  const prisma = {
    user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', firstName: 'Seller', emailVerifiedAt: null, isActive: true }) },
    $transaction: async () => { writes++; },
  };
  const service = new EmailVerificationService(prisma, { get: () => undefined });
  await assert.rejects(service.request('user-1'), error => error instanceof ServiceUnavailableException);
  assert.equal(writes, 0);
});

test('email verification stores only a hash and consumes a valid token once', async () => {
  let stored;
  let consumed = 0;
  let userVerified = 0;
  let deleted = 0;
  const originalFetch = global.fetch;
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    const match = body.html.match(/token=([^&"]+)/);
    assert.ok(match);
    stored.emailTokenFromEmail = decodeURIComponent(match[1]);
    return { ok: true };
  };
  const prisma = {
    user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', firstName: 'Seller', emailVerifiedAt: null, isActive: true }) },
    emailVerificationToken: {
      deleteMany: async () => { deleted++; return { count: 1 }; },
      create: async args => { stored = args.data; return stored; },
      findUnique: async () => ({ id: 'token-1', userId: 'user-1', expiresAt: new Date(Date.now() + 60_000), consumedAt: null }),
    },
    $transaction: async operation => {
      const tx = {
      emailVerificationToken: {
        updateMany: async args => {
          assert.equal(args.where.consumedAt, null);
          consumed++;
          return { count: 1 };
        },
        deleteMany: async () => ({ count: 0 }),
      },
      user: { updateMany: async () => { userVerified++; return { count: 1 }; } },
      };
      return Array.isArray(operation) ? Promise.all(operation) : operation(tx);
    },
  };
  const config = { get: key => ({ RESEND_API_KEY: 'test-key', EMAIL_FROM: 'NexaMarket <verify@example.com>', WEB_ORIGIN: 'https://nexamarket-web.onrender.com' })[key] };
  try {
    const service = new EmailVerificationService(prisma, config);
    await service.request('user-1');
    assert.equal(typeof stored.tokenHash, 'string');
    assert.equal(stored.tokenHash.length, 64);
    assert.equal(stored.expiresAt.getTime() > Date.now(), true);
    assert.equal(stored.emailTokenFromEmail.length, 43);
    await service.confirm(stored.emailTokenFromEmail);
    assert.equal(consumed, 1);
    assert.equal(userVerified, 1);
    assert.equal(deleted, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test('email verification rejects malformed and expired tokens', async () => {
  const prisma = {
    emailVerificationToken: {
      findUnique: async () => ({ id: 'token-1', userId: 'user-1', expiresAt: new Date(Date.now() - 1000), consumedAt: null }),
    },
  };
  const service = new EmailVerificationService(prisma, { get: () => undefined });
  await assert.rejects(service.confirm('short'), error => error instanceof BadRequestException);
  await assert.rejects(service.confirm('a'.repeat(43)), error => error instanceof BadRequestException);
});
