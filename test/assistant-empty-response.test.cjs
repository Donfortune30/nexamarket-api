const test = require('node:test');
const assert = require('node:assert/strict');
const { AssistantService } = require('../dist/assistant/assistant.service');
const { UserRole } = require('@prisma/client');

function createService() {
  const config = { get: key => ({
    CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    CLOUDFLARE_AI_TOKEN: 'test-token',
  })[key] };
  const prisma = { product: { findMany: async () => [] } };
  return new AssistantService(config, prisma);
}

test('Nexa Assist disables hidden reasoning and returns Cloudflare chat completion text', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let requestBody;
  global.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      success: true,
      result: { choices: [{ message: { role: 'assistant', content: 'Hello from Nexa Assist.' }, finish_reason: 'stop' }] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await createService().reply({ id: 'customer-1', role: UserRole.CUSTOMER }, 'Hello');
  assert.equal(result.reply, 'Hello from Nexa Assist.');
  assert.deepEqual(requestBody.chat_template_kwargs, { enable_thinking: false });
  assert.equal(requestBody.max_completion_tokens, 900);
});

test('Nexa Assist accepts direct Cloudflare chat-completion output', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { role: 'assistant', content: 'Direct completion.' }, finish_reason: 'stop' }],
  }), { status: 200 });
  const result = await createService().reply({ id: 'customer-1', role: UserRole.CUSTOMER }, 'Hello');
  assert.equal(result.reply, 'Direct completion.');
});

test('Nexa Assist rejects empty output with a stable readable error', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async () => new Response(JSON.stringify({
    success: true,
    result: { choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'length' }] },
  }), { status: 200 });
  await assert.rejects(
    createService().reply({ id: 'customer-1', role: UserRole.CUSTOMER }, 'Hello'),
    /could not generate a text answer/,
  );
});
