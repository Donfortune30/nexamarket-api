'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/auth/nexamail.client.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText;
const loaded = new Module(path.join(__dirname, 'nexamail.client.test.cjs'), module);
loaded.filename = path.join(__dirname, 'nexamail.client.test.cjs');
loaded.paths = module.paths;
loaded._compile(compiled, loaded.filename);
const { sendNexaMail } = loaded.exports;
const config = values => ({ get: key => values[key] });

test('NexaMail client posts authenticated transactional message and accepts queued response', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return { status: 202 };
  };
  try {
    await sendNexaMail(config({
      NEXAMAIL_API_URL: 'https://mail.example.com/',
      NEXAMAIL_API_KEY: 'private-api-key',
      EMAIL_FROM: 'NexaMarket <no-reply@example.com>',
      EMAIL_FROM_NAME: 'NexaMarket',
    }), { to: 'buyer@example.com', subject: 'Verify', text: 'code', html: '<p>code</p>', tag: 'email-verification' });
    assert.equal(request.url, 'https://mail.example.com/v1/messages');
    assert.equal(request.options.headers.Authorization, 'Bearer private-api-key');
    assert.equal(request.options.headers['Content-Type'], 'application/json');
    const payload = JSON.parse(request.options.body);
    assert.equal(payload.to, 'buyer@example.com');
    assert.equal(payload.from, 'NexaMarket <no-reply@example.com>');
    assert.equal(payload.tag, 'email-verification');
  } finally {
    global.fetch = originalFetch;
  }
});

test('NexaMail client fails closed when required configuration is missing', async () => {
  await assert.rejects(
    sendNexaMail(config({ NEXAMAIL_API_URL: 'https://mail.example.com', EMAIL_FROM: 'no-reply@example.com' }), {
      to: 'buyer@example.com', subject: 'Verify', text: 'code', html: '<p>code</p>', tag: 'email-verification',
    }),
    /not configured/,
  );
});

test('NexaMail client rejects non-202 responses without exposing credentials', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ status: 503 });
  try {
    await assert.rejects(
      sendNexaMail(config({
        NEXAMAIL_API_URL: 'https://mail.example.com',
        NEXAMAIL_API_KEY: 'do-not-leak-this',
        EMAIL_FROM: 'no-reply@example.com',
      }), { to: 'buyer@example.com', subject: 'Reset', text: 'link', html: '<p>link</p>', tag: 'password-reset' }),
      error => error.message.includes('503') && !error.message.includes('do-not-leak-this'),
    );
  } finally {
    global.fetch = originalFetch;
  }
});
