const test = require('node:test');
const assert = require('node:assert/strict');
const { BadGatewayException, BadRequestException, ConflictException } = require('@nestjs/common');
const { EmailVerificationService } = require('../dist/auth/email-verification.service');

const config = { get: key => ({ JWT_SECRET: 'x'.repeat(40), RESEND_API_KEY: 're_test_key', EMAIL_FROM: 'NexaMarket <verified@example.com>' })[key] };

test('email verification request sends a one-time code to the registered address', async () => {
  let stored;
  let updated;
  let sent;
  const prisma = {
    user: {
      findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: null }),
      updateMany: async args => { updated = args; return { count: 1 }; },
    },
    emailVerificationToken: {
      create: async args => { stored = args.data; return { id: 'token-1' }; },
      deleteMany: async () => ({ count: 1 }),
    },
  };
  const previousFetch = global.fetch;
  global.fetch = async (url, init) => {
    sent = { url, headers: init.headers, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ id: 'email-1' }) };
  };
  try {
    const result = await new EmailVerificationService(prisma, config).request('user-1');
    assert.equal(result.sent, true);
    assert.equal(sent.url, 'https://api.resend.com/emails');
    assert.deepEqual(sent.body.to, ['seller@example.com']);
    assert.match(sent.body.text, /\d{6}/);
    assert.equal(stored.issuedById, null);
    assert.equal(stored.tokenHash.length, 64);
    assert.ok(updated.data.emailVerificationRequestedAt instanceof Date);
  } finally { global.fetch = previousFetch; }
});

test('email verification fails clearly when the email provider is not configured', async () => {
  const prisma = { user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: null }) } };
  const noEmailConfig = { get: key => key === 'JWT_SECRET' ? 'x'.repeat(40) : undefined };
  await assert.rejects(new EmailVerificationService(prisma, noEmailConfig).request('user-1'), error => error instanceof BadGatewayException);
});

test('email verification request is rate limited after a recent send', async () => {
  const prisma = { user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: new Date() }) } };
  await assert.rejects(new EmailVerificationService(prisma, config).request('user-1'), error => error instanceof ConflictException);
});

test('failed provider delivery removes the unusable token and reports a delivery error', async () => {
  let deleted = false;
  const prisma = {
    user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: null }) },
    emailVerificationToken: {
      create: async () => ({ id: 'token-1' }),
      deleteMany: async () => { deleted = true; return { count: 1 }; },
    },
  };
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: false, json: async () => ({ message: 'Rejected' }) });
  try {
    await assert.rejects(new EmailVerificationService(prisma, config).request('user-1'), error => error instanceof BadGatewayException);
    assert.equal(deleted, true);
  } finally { global.fetch = previousFetch; }
});

test('email verification consumes a valid one-time code once', async () => {
  const { createHmac } = require('node:crypto');
  const code = '123456';
  const tokenHash = createHmac('sha256', 'x'.repeat(40)).update(code).digest('hex');
  let verified = 0;
  let consumed = 0;
  const prisma = {
    emailVerificationToken: {
      findFirst: async () => ({ id: 'token-1', tokenHash, expiresAt: new Date(Date.now() + 60_000), consumedAt: null, attempts: 0 }),
      updateMany: async () => { consumed++; return { count: 1 }; },
    },
    user: { updateMany: async () => { verified++; return { count: 1 }; } },
  };
  await new EmailVerificationService(prisma, config).confirm('user-1', code);
  assert.equal(consumed, 2);
  assert.equal(verified, 1);
});

test('email verification rejects malformed and expired codes', async () => {
  const prisma = { emailVerificationToken: { findFirst: async () => ({ id: 'token-1', tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() - 1000), attempts: 0 }) } };
  const service = new EmailVerificationService(prisma, config);
  await assert.rejects(service.confirm('user-1', '123'), error => error instanceof BadRequestException);
  await assert.rejects(service.confirm('user-1', '123456'), error => error instanceof BadRequestException);
});
