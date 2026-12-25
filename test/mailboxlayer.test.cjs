const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { MailboxlayerService } = require('../dist/auth/mailboxlayer.service');

function serviceWith(key = 'apilayer-test-key') {
  return new MailboxlayerService({ get: name => name === 'APILAYER_ACCESS_KEY' ? key : undefined });
}

test('Mailboxlayer validates server-side and does not reject free email providers', async () => {
  const previousFetch = global.fetch;
  let requested;
  global.fetch = async url => {
    requested = new URL(url);
    return { ok: true, json: async () => ({ format_valid: true, disposable: false, free: true, score: 0.82 }) };
  };
  try {
    await serviceWith().validateForRegistration('Customer@Gmail.com');
    assert.equal(requested.hostname, 'api.apilayer.net');
    assert.equal(requested.searchParams.get('email'), 'customer@gmail.com');
    assert.equal(requested.searchParams.get('access_key'), 'apilayer-test-key');
  } finally { global.fetch = previousFetch; }
});

test('Mailboxlayer rejects disposable email addresses', async () => {
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ format_valid: true, disposable: true }) });
  try {
    await assert.rejects(serviceWith().validateForRegistration('throwaway@example.test'), error => error instanceof BadRequestException);
  } finally { global.fetch = previousFetch; }
});

test('Mailboxlayer suggests correction for likely email typos', async () => {
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ format_valid: true, did_you_mean: 'user@gmail.com', disposable: false }) });
  try {
    await assert.rejects(serviceWith().validateForRegistration('user@gmial.com'), /Did you mean user@gmail.com/);
  } finally { global.fetch = previousFetch; }
});

test('Mailboxlayer rejects invalid syntax', async () => {
  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ format_valid: false }) });
  try {
    await assert.rejects(serviceWith().validateForRegistration('bad@example'), error => error instanceof BadRequestException);
  } finally { global.fetch = previousFetch; }
});

test('Mailboxlayer outage fails open so mandatory OTP can continue', async () => {
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error('network unavailable'); };
  try { await serviceWith().validateForRegistration('customer@example.com'); }
  finally { global.fetch = previousFetch; }
});

test('Mailboxlayer is skipped when no API key is configured', async () => {
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error('must not call'); };
  try { await serviceWith('').validateForRegistration('customer@example.com'); }
  finally { global.fetch = previousFetch; }
});

test('Mailboxlayer caches normalized results to avoid repeat API usage', async () => {
  const previousFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; return { ok: true, json: async () => ({ format_valid: true, disposable: false }) }; };
  try {
    const service = serviceWith();
    await service.validateForRegistration('Customer@example.com');
    await service.validateForRegistration('customer@example.com');
    assert.equal(calls, 1);
  } finally { global.fetch = previousFetch; }
});
