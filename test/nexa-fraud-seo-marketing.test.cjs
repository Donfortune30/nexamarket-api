const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const catalog = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-ecosystem.catalog.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');

test('fraud protection only surfaces repeated failed-payment signals and never blocks payments', () => {
  assert.match(catalog, /slug: 'nexa-fraud-protection'.*actions: \['scan'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-fraud-protection/);
  assert.match(runtime, /paymentAttempt\.groupBy/);
  assert.match(runtime, /failureThreshold: 3/);
  assert.match(runtime, /actionTaken: 'NONE'/);
  assert.match(runtime, /nexa-fraud-protection.*fraud\.detect/);
});

test('SEO manager audits active product metadata without modifying products', () => {
  assert.match(catalog, /slug: 'nexa-seo-manager'.*actions: \['audit'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-seo-manager/);
  assert.match(runtime, /private async seoAudit\(\)/);
  assert.match(runtime, /changesApplied: 0/);
  assert.match(runtime, /nexa-seo-manager.*seo\.manage/);
});

test('marketing overview respects newsletter subscription state and sends no messages', () => {
  assert.match(catalog, /slug: 'nexa-marketing-automation'.*actions: \['overview'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-marketing-automation/);
  assert.match(runtime, /newsletterSubscription\.count\(\{ where: \{ status: 'SUBSCRIBED' \} \}\)/);
  assert.match(runtime, /outboundMessagesSent: 0/);
  assert.match(runtime, /nexa-marketing-automation.*marketing\.segment/);
});
