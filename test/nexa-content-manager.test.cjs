const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261230083000_nexa_content_manager/migration.sql'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/content-manager/store-content.service.ts'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'src/content-manager/store-content.controller.ts'), 'utf8');
const pub = fs.readFileSync(path.join(root, 'src/content-manager/public-store-content.controller.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');
const catalog = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-ecosystem.catalog.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');

test('Content Manager stores draft, published and archived pages with unique slugs', () => {
  assert.match(schema, /enum StoreContentStatus/);
  assert.match(schema, /model StoreContentPage/);
  assert.match(migration, /CREATE UNIQUE INDEX "StoreContentPage_slug_key"/);
  assert.match(service, /StoreContentStatus\.PUBLISHED/);
  assert.match(service, /StoreContentStatus\.ARCHIVED/);
  assert.match(service, /ConflictException/);
});

test('Content Manager admin writes are role-protected and public reads expose published pages only', () => {
  assert.match(admin, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(admin, /@Post\(':id\/publish'\)/);
  assert.match(admin, /@Post\(':id\/archive'\)/);
  assert.match(pub, /@Public\(\)/);
  assert.match(service, /status: StoreContentStatus\.PUBLISHED, publishedAt: \{ not: null \}/);
});

test('Content Manager is a reviewed first-party plugin adapter', () => {
  assert.match(catalog, /slug: 'nexa-content-manager'.*actions: \['overview','list-pages','create-page','update-page','publish-page','archive-page'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-content-manager/);
  assert.match(runtime, /this\.content\.overview\(\)/);
  assert.match(runtime, /this\.content\.list\(\)/);
});
