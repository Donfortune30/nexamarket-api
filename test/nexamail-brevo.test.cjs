'use strict';
process.env.BREVO_API_KEY = 'test-brevo-key';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sendViaBrevo, parseSender } = require('../nexamail/server');

test('parses a verified sender display name and email', () => {
  assert.deepEqual(parseSender('NexaMarket <nexamarket.test@gmail.com>'), { name: 'NexaMarket', email: 'nexamarket.test@gmail.com' });
});
test('rejects malformed sender addresses', () => {
  assert.throws(() => parseSender('not-an-email'), /missing or invalid/);
});
test('sends transactional content through Brevo and returns its message id', async () => {
  const originalFetch = global.fetch; let request;
  global.fetch = async (url, options) => { request = { url, options }; return { ok: true, status: 201, json: async () => ({ messageId: '<brevo-message-123>' }) }; };
  try {
    const result = await sendViaBrevo({ sender: 'NexaMarket <nexamarket.test@gmail.com>', recipient: 'buyer@example.com', subject: 'Your NexaMarket code', text_body: '123456', html_body: '<b>123456</b>', tag: 'email-verification' });
    assert.equal(result.messageId, '<brevo-message-123>');
    assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(request.options.headers['api-key'], 'test-brevo-key');
    const payload = JSON.parse(request.options.body);
    assert.deepEqual(payload.sender, { name: 'NexaMarket', email: 'nexamarket.test@gmail.com' });
    assert.deepEqual(payload.to, [{ email: 'buyer@example.com' }]);
    assert.equal(payload.htmlContent, '<b>123456</b>'); assert.equal(payload.textContent, undefined);
  } finally { global.fetch = originalFetch; }
});
test('reports Brevo API rejection details', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ message: 'Sender is not verified' }) });
  try { await assert.rejects(() => sendViaBrevo({ sender: 'NexaMarket <nexamarket.test@gmail.com>', recipient: 'buyer@example.com', subject: 'OTP', text_body: '123456' }), /Brevo rejected message: Sender is not verified/); }
  finally { global.fetch = originalFetch; }
});
