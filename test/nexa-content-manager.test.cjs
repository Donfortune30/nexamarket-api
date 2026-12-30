const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const catalog = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-ecosystem.catalog.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/marketplace-plugins/store-content-pages.service.ts'), 'utf8');
const publicController = fs.readFileSync(path.join(root, 'src/marketplace-plugins/public-content-pages.controller.ts'), 'utf8');
const adminController = fs.readFileSync(path.join(root, 'src/marketplace-plugins/admin-content-pages.controller.ts'), 'utf8');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');

test('Nexa Content Manager is registered as a reviewed native adapter with explicit actions', () => {
  assert.match(catalog, /slug: 'nexa-content-manager'.*actions: \['list-pages', 'create-page', 'update-page', 'publish-page', 'archive-page'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-content-manager/);
  assert.match(runtime, /case 'nexa-content-manager'/);
  assert.match(runtime, /content\.manage/);
});

test('content pages persist drafts and only publish explicit pages', () => {
  assert.match(schema, /model StoreContentPage/);
  assert.match(schema, /enum StoreContentPageStatus/);
  assert.match(service, /storeContentPage\.upsert/);
  assert.match(service, /status: 'PUBLISHED'/);
  assert.match(service, /status: 'ARCHIVED'/);
  assert.match(service, /status: 'PUBLISHED', publishedAt: \{ not: null \}/);
});

test('public content route exposes published pages and admin endpoints require ADMIN', () => {
  assert.match(publicController, /@Controller\('content\/pages'\)/);
  assert.match(publicController, /@Public\(\)/);
  assert.match(adminController, /@Controller\('admin\/content\/pages'\)/);
  assert.match(adminController, /@Roles\(UserRole\.ADMIN\)/);
});

test('content manager validates page slugs, title and body length', () => {
  assert.match(service, /URL-safe page slug/);
  assert.match(service, /Page title is required/);
  assert.match(service, /100,000 characters or fewer/);
});
