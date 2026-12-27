'use strict';
process.env.BREVO_API_KEY = 'test-brevo-key';
process.env.EMAIL_FROM = 'NexaMarket <nexamarket.test@gmail.com>';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sendViaBrevo, parseSender, emailValid } = require('./server');

test('parses display-name sender addresses', () => {
  assert.deepEqual(parseSender('NexaMarket <nexamarket.test@gmail.com>'), { name: 'NexaMarket', email: 'nexamarket.test@gmail.com' });
});
test('rejects malformed sender addresses', () => {
  assert.throws(() => parseSender('not-an-email'), /missing or invalid/);
});
test('sends transactional content to Brevo and records provider message id', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 201, json: async () => ({ messageId: '<brevo-message-123>' }) };
  };
  try {
    const result = await sendViaBrevo({ sender: 'NexaMarket <nexamarket.test@gmail.com>', recipient: 'buyer@example.com', subject: 'Your NexaMarket code', text_body: '123456', html_body: '<b>123456</b>', tag: 'email-verification' });
    assert.equal(result.messageId, '<brevo-message-123>');
    assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(request.options.headers['api-key'], 'test-brevo-key');
    const body = JSON.parse(request.options.body);
    assert.deepEqual(body.sender, { name: 'NexaMarket', email: 'nexamarket.test@gmail.com' });
    assert.deepEqual(body.to, [{ email: 'buyer@example.com' }]);
    assert.equal(body.textContent, '123456');
    assert.equal(body.htmlContent, '<b>123456</b>');
  } finally { global.fetch = originalFetch; }
});
test('surfaces Brevo API rejection details without exposing credentials', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ message: 'Sender is not verified' }) });
  try {
    await assert.rejects(() => sendViaBrevo({ sender: 'NexaMarket <nexamarket.test@gmail.com>', recipient: 'buyer@example.com', subject: 'OTP', text_body: '123456' }), /Brevo rejected message: Sender is not verified/);
  } finally { global.fetch = originalFetch; }
});
