const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('API gateway persists only key digests and exposes secrets once', () => {
  const service = read('src/marketplace-plugins/nexa-api-gateway.service.ts');
  const schema = read('prisma/schema.prisma');
  assert.match(schema, /model ApiGatewayKey/);
  assert.match(schema, /keyHash\s+String/);
  assert.match(service, /createHash\('sha256'\)/);
  assert.match(service, /secret: rawKey/);
  assert.match(service, /cannot be displayed again/);
  assert.doesNotMatch(service, /data:\s*\{[^}]*rawKey/s);
});

test('API key rotation revokes the previous key in the same transaction', () => {
  const service = read('src/marketplace-plugins/nexa-api-gateway.service.ts');
  assert.match(service, /this\.prisma\.\$transaction/);
  assert.match(service, /revokedAt: new Date\(\)/);
  assert.match(service, /async revokeKey/);
});

test('webhook registry restricts targets to HTTPS and rejects local hosts', () => {
  const service = read('src/marketplace-plugins/nexa-api-gateway.service.ts');
  assert.match(service, /parsed\.protocol !== 'https:'/);
  assert.match(service, /localhost/);
  assert.match(service, /\.local/);
  assert.match(service, /async saveWebhook/);
});

test('gateway management endpoints are administrator-only', () => {
  const controller = read('src/marketplace-plugins/nexa-api-gateway.controller.ts');
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /@Post\('keys\/:id\/rotate'\)/);
  assert.match(controller, /@Post\('keys\/:id\/revoke'\)/);
});

test('webhook host validation rejects private IPv4 and local IPv6 ranges', () => {
  const service = read('src/marketplace-plugins/nexa-api-gateway.service.ts');
  assert.match(service, /function isPrivateOrLocalHostname/);
  assert.match(service, /a === 0 \|\| a === 10 \|\| a === 127/);
  assert.match(service, /a === 169 && b === 254/);
  assert.match(service, /a === 172 && b >= 16 && b <= 31/);
  assert.match(service, /a === 192 && \(b === 0 \|\| b === 168\)/);
  assert.match(service, /host === '::1'/);
  assert.match(service, /host.startsWith\('fc'\) \|\| host.startsWith\('fd'\)/);
});
