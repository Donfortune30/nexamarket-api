const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('seller order conversations are scoped to a vendor and vendor order', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261222160000_order_linked_seller_support/migration.sql'), 'utf8');
  assert.match(schema, /vendorOrderId String\?\s+@unique/);
  assert.match(schema, /vendorId\s+String\?/);
  assert.match(migration, /SupportTicket_vendorOrderId_key/);
  assert.match(migration, /SupportTicket_vendorId_fkey/);
});

test('seller conversation endpoints require the vendor role and filter by owned vendor', () => {
  const controller = fs.readFileSync(path.join(root, 'src/support/support.controller.ts'), 'utf8');
  const service = fs.readFileSync(path.join(root, 'src/support/support.service.ts'), 'utf8');
  assert.match(controller, /@Get\('vendor\/tickets'\)[\s\S]*?@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Post\('vendor\/tickets\/:id\/reply'\)[\s\S]*?@Roles\(UserRole\.VENDOR\)/);
  assert.match(service, /where: \{ vendorId: vendor\.id \}/);
  assert.match(service, /where: \{ id: ticketId, vendorId: vendor\.id \}/);
});

test('private seller conversations reject personal contact details and notify both participants', () => {
  const service = fs.readFileSync(path.join(root, 'src/support/support.service.ts'), 'utf8');
  assert.match(service, /validatePrivateMessage/);
  assert.match(service, /SELLER_SUPPORT_NEW/);
  assert.match(service, /SELLER_SUPPORT_MESSAGE/);
  assert.match(service, /SELLER_SUPPORT_REPLY/);
});
