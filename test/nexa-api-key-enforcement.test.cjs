const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('public API requires a digest-verified Nexa API key and declared scopes', () => {
  const guard = read('src/marketplace-plugins/nexa-api-key.guard.ts');
  const controller = read('src/marketplace-plugins/nexa-public-api.controller.ts');
  assert.match(guard, /createHash\\('sha256'\\)/);
  assert.match(guard, /timingSafeEqual/);
  assert.match(guard, /revokedAt/);
  assert.match(guard, /expiresAt/);
  assert.match(guard, /required\\.some\\(scope => !row\\.scopes\\.includes\\(scope\\)\\)/);
  assert.match(controller, /@UseGuards\\(NexaApiKeyGuard\\)/);
  assert.match(controller, /@RequireNexaApiScopes\\('catalog\\.read'\\)/);
});

test('API request accounting enforces atomic minute and monthly windows', () => {
  const guard = read('src/marketplace-plugins/nexa-api-key.guard.ts');
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261230180000_nexa_api_key_enforcement/migration.sql');
  assert.match(guard, /UPDATE "ApiGatewayKey"/);
  assert.match(guard, /"minuteWindowCount" < "rateLimitPerMinute"/);
  assert.match(guard, /"usageCount" < "monthlyQuota"/);
  assert.match(guard, /HttpStatus\\.TOO_MANY_REQUESTS/);
  assert.match(schema, /minuteWindowStart\\s+DateTime\\?/);
  assert.match(schema, /quotaWindowStart\\s+DateTime\\?/);
  assert.match(migration, /ADD COLUMN "minuteWindowCount"/);
});

test('public product API only returns active products from approved vendors', () => {
  const controller = read('src/marketplace-plugins/nexa-public-api.controller.ts');
  assert.match(controller, /status: 'ACTIVE'/);
  assert.match(controller, /status: 'APPROVED'/);
  assert.match(controller, /Math\\.min\\(50/);
  assert.match(controller, /pagination:/);
});

test('API key guard is registered only for the public API controller', () => {
  const module = read('src/marketplace-plugins/marketplace-plugins.module.ts');
  const controller = read('src/marketplace-plugins/nexa-public-api.controller.ts');
  assert.match(module, /NexaApiKeyGuard/);
  assert.match(module, /NexaPublicApiController/);
  assert.match(controller, /@Public\\(\\)/);
});
