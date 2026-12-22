const test = require('node:test');
const assert = require('node:assert/strict');
const { BadGatewayException, BadRequestException, ConflictException } = require('@nestjs/common');
const { EmailVerificationService } = require('../dist/auth/email-verification.service');

const baseConfig = {
  JWT_SECRET: 'x'.repeat(40),
  RESEND_API_KEY: 're_test_key',
  EMAIL_FROM: 'verified@example.com',
  EMAIL_FROM_NAME: 'NexaMarket',
};
const config = { get: key => baseConfig[key] };

function makePrisma(overrides = {}) {
  return {
    user: {
      findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: null }),
      updateMany: async () => ({ count: 1 }),
      ...(overrides.user || {}),
    },
    emailVerificationToken: {
      create: async () => ({ id: 'token-1' }),
      deleteMany: async () => ({ count: 1 }),
      ...(overrides.emailVerificationToken || {}),
    },
  };
}

test('email verification uses Mailjet when both Mailjet credentials are configured', async () => {
  let sent;
  const previousFetch = global.fetch;
  global.fetch = async (url, init) => {
    sent = { url, headers: init.headers, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ Messages: [{ Status: 'success' }] }) };
  };
  const mailjetConfig = { get: key => ({
    ...baseConfig,
    MAILJET_API_KEY: 'mailjet-public-key',
    MAILJET_SECRET_KEY: 'mailjet-secret-key',
  })[key] };
  try {
    const result = await new EmailVerificationService(makePrisma(), mailjetConfig).request('user-1');
    assert.equal(result.sent, true);
    assert.equal(sent.url, 'https://api.mailjet.com/v3.1/send');
    assert.equal(sent.body.Messages[0].From.Email, 'verified@example.com');
    assert.equal(sent.body.Messages[0].From.Name, 'NexaMarket');
    assert.deepEqual(sent.body.Messages[0].To, [{ Email: 'seller@example.com' }]);
    assert.match(sent.body.Messages[0].TextPart, /\d{6}/);
    assert.match(sent.headers.Authorization, /^Basic /);
  } finally { global.fetch = previousFetch; }
});

test('email verification retains Resend as fallback when Mailjet is not configured', async () => {
  let sent;
  const previousFetch = global.fetch;
  global.fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ id: 'email-1' }) };
  };
  try {
    const result = await new EmailVerificationService(makePrisma(), config).request('user-1');
    assert.equal(result.sent, true);
    assert.equal(sent.url, 'https://api.resend.com/emails');
    assert.deepEqual(sent.body.to, ['seller@example.com']);
  } finally { global.fetch = previousFetch; }
});

test('email verification fails clearly when no email provider is configured', async () => {
  const noEmailConfig = { get: key => key === 'JWT_SECRET' ? 'x'.repeat(40) : undefined };
  await assert.rejects(new EmailVerificationService(makePrisma(), noEmailConfig).request('user-1'), error => error instanceof BadGatewayException);
});

test('email verification request is rate limited after a recent send', async () => {
  const prisma = makePrisma({ user: { findUnique: async () => ({ id: 'user-1', email: 'seller@example.com', emailVerifiedAt: null, isActive: true, emailVerificationRequestedAt: new Date() }) } });
  await assert.rejects(new EmailVerificationService(prisma, config).request('user-1'), error => error instanceof ConflictException);
});

test('failed provider delivery removes the unusable token and reports a delivery error', async () => {
  let deleted = false;
  const prisma = makePrisma({ emailVerificationToken: { deleteMany: async () => { deleted = true; return { count: 1 }; } } });
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ ErrorMessage: 'Rejected' }) });
  try {
    await assert.rejects(new EmailVerificationService(prisma, {
      get: key => ({ ...baseConfig, MAILJET_API_KEY: 'key', MAILJET_SECRET_KEY: 'secret' })[key],
    }).request('user-1'), error => error instanceof BadGatewayException);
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
