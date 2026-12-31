const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('webhook delivery queue is durable, idempotent and indexed for due work', () => {
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261231100000_nexa_webhook_delivery_engine/migration.sql');
  assert.match(schema, /model ApiGatewayWebhookDelivery/);
  assert.match(schema, /@@unique\(\[webhookId, eventId\]\)/);
  assert.match(schema, /@@index\(\[status, nextAttemptAt\]\)/);
  assert.match(migration, /ON DELETE CASCADE/);
});

test('webhook delivery signs event payloads and pins validated public DNS addresses', () => {
  const service = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  const signer = read('src/marketplace-plugins/nexa-webhook-signature.ts');
  assert.match(signer, /createHmac\('sha256'/);
  assert.match(service, /createWebhookSignature\(secret, timestamp, delivery\.eventId/);
  assert.match(service, /X-Nexa-Signature/);
  assert.match(service, /lookup\(url\.hostname/);
  assert.match(service, /resolved\.some\(item => !isPublicAddress/);
  assert.match(service, /lookup:.*pinned|lookup:.*address/s);
  assert.match(service, /MAX_PAYLOAD_BYTES/);
  assert.match(service, /timeout: 10000/);
});

test('webhook delivery retries are bounded and exponentially delayed', () => {
  const service = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  assert.match(service, /MAX_ATTEMPTS = 8/);
  assert.match(service, /status: retry \? 'RETRYING' : 'FAILED'/);
  assert.match(service, /2 \*\* Math\.min/);
});

test('webhook signing secret is encrypted at rest and returned only on creation', () => {
  const gateway = read('src/marketplace-plugins/nexa-api-gateway.service.ts');
  const delivery = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  assert.match(gateway, /signingSecretCiphertext: encryptWebhookSecret\(signingSecret\)/);
  assert.match(gateway, /signingSecret, warning/);
  assert.match(delivery, /aes-256-gcm/);
  assert.match(delivery, /decryptWebhookSecret/);
});

test('admin webhook delivery endpoints are role protected', () => {
  const controller = read('src/marketplace-plugins/nexa-api-gateway.controller.ts');
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /webhooks\/:id\/test/);
  assert.match(controller, /webhook-deliveries\/:id\/retry/);
  assert.match(controller, /webhook-deliveries/);
});


test('webhook signature contract round-trips exact raw bytes and rejects tampering', () => {
  const { createWebhookSignature, verifyWebhookSignature } = require('../dist/marketplace-plugins/nexa-webhook-signature.js');
  const secret = 'nexa-test-signing-secret';
  const timestamp = '1798714800';
  const eventId = 'evt_contract_123';
  const rawBody = Buffer.from('{"id":"evt_contract_123","type":"webhook.test","data":{"message":"NexaMarket webhook test"}}', 'utf8');
  const signature = createWebhookSignature(secret, timestamp, eventId, rawBody);

  assert.match(signature, /^sha256=[a-f0-9]{64}$/);
  assert.equal(verifyWebhookSignature(secret, timestamp, eventId, rawBody, signature), true);
  assert.equal(verifyWebhookSignature(secret, timestamp, eventId, Buffer.from(rawBody.toString() + ' '), signature), false);
  assert.equal(verifyWebhookSignature(secret, timestamp, 'evt_other', rawBody, signature), false);
  assert.equal(verifyWebhookSignature('wrong-secret', timestamp, eventId, rawBody, signature), false);
  assert.equal(verifyWebhookSignature(secret, timestamp, eventId, rawBody, 'sha256=invalid'), false);
});
