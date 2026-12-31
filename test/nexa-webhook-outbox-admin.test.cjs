const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = file => fs.readFileSync(file, 'utf8');

test('admin API exposes outbox queue health, history and failed-event retry', () => {
  const controller = read('src/marketplace-plugins/nexa-api-gateway.controller.ts');
  const service = read('src/marketplace-plugins/nexa-webhook-delivery.service.ts');
  assert.match(controller, /@Get\('webhook-outbox\/overview'\)/);
  assert.match(controller, /@Get\('webhook-outbox'\)/);
  assert.match(controller, /@Post\('webhook-outbox\/:id\/retry'\)/);
  assert.match(service, /async outboxOverview\(\)/);
  assert.match(service, /async listOutboxEvents\(\)/);
  assert.match(service, /async retryOutboxEvent\(id: string\)/);
  assert.match(service, /Only failed outbox events can be retried/);
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
});
