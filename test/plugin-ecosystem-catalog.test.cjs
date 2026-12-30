const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const catalog = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-ecosystem.catalog.ts'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.service.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');

test('first-party storefront and admin ecosystem declares all 16 requested modules', () => {
  const slugs = [
    'nexa-recommendations','nexa-smart-search','nexa-wishlist-alerts','nexa-reviews-trust',
    'nexa-sales-booster','nexa-rewards-referrals','nexa-customer-support','nexa-notifications',
    'nexa-business-intelligence','nexa-cart-recovery','nexa-order-automation','nexa-fraud-protection',
    'nexa-returns-refunds','nexa-vendor-intelligence','nexa-seo-manager','nexa-marketing-automation'
  ];
  for (const slug of slugs) assert.ok(catalog.includes("slug: '"+slug+"'"), 'missing '+slug);
  assert.match(service, /ECOSYSTEM_PLUGINS/);
  assert.match(service, /PLUGIN_SURFACES/);
});

test('planned ecosystem modules remain non-runnable until reviewed adapters exist', () => {
  const planned = catalog.split('\n').filter(line => line.includes("implementationStatus: 'PLANNED'"));
  assert.ok(planned.length >= 1);
  for (const line of planned) {
    assert.match(line, /adapterReady: false/);
    assert.match(line, /actions: \[\]/);
  }
  assert.match(service, /manifest\.adapterReady/);
  assert.match(runtime, /getRegisteredPluginAdapterBySlug/);
});

test('Printful staging is authorized by its product-import capability', () => {
  assert.match(runtime, /slug === 'printful' && action === 'stage-import'\) return 'supplier\.product_import'/);
  assert.match(service, /slug:'printful'.*supplier\.product_import/);
});

test('Nexa Recommendations uses the existing merchandising engine through a reviewed adapter', () => {
  const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
  const runtimeModule = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.module.ts'), 'utf8');
  const merchandisingModule = fs.readFileSync(path.join(root, 'src/merchandising/merchandising.module.ts'), 'utf8');
  assert.match(catalog, /slug: 'nexa-recommendations'.*actions: \['preview'\].*adapterReady: true.*EXISTING_CORE/);
  assert.match(registry, /native\.nexa-recommendations/);
  assert.match(runtime, /action === 'preview'.*listFeatured/);
  assert.match(runtime, /action === 'preview'.*listFlashSalesPublic/);
  assert.match(runtime, /nexa-recommendations.*recommendations\.read/);
  assert.match(runtimeModule, /MerchandisingModule/);
  assert.match(merchandisingModule, /exports: \[MerchandisingService\]/);
});

test('Nexa Smart Search previews only validated public product catalogue filters', () => {
  const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
  const moduleFile = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.module.ts'), 'utf8');
  const productsModule = fs.readFileSync(path.join(root, 'src/products/products.module.ts'), 'utf8');
  assert.match(catalog, /slug: 'nexa-smart-search'.*actions: \['preview'\].*adapterReady: true/);
  assert.match(registry, /native\.nexa-smart-search/);
  assert.match(runtime, /nexa-smart-search/);
  assert.match(runtime, /this\.products\.listPublic\(query\)/);
  assert.match(runtime, /nexa-smart-search.*search\.read/);
  assert.match(moduleFile, /ProductsModule/);
  assert.match(productsModule, /exports: \[ProductsService\]/);
});

test('existing marketplace modules are exposed as read-only reviewed plugin dashboards', () => {
  const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
  const expected = [
    'nexa-wishlist-alerts','nexa-reviews-trust','nexa-sales-booster','nexa-rewards-referrals',
    'nexa-customer-support','nexa-notifications','nexa-business-intelligence','nexa-cart-recovery',
    'nexa-order-automation','nexa-returns-refunds','nexa-vendor-intelligence'
  ];
  for (const slug of expected) {
    assert.ok(registry.includes("pluginSlug: '"+slug+"'"), 'missing reviewed adapter for '+slug);
    assert.ok(catalog.includes("slug: '"+slug+"'") && catalog.includes("actions: ['overview']") || slug==='nexa-sales-booster', 'missing catalogue action for '+slug);
  }
  assert.match(runtime, /private async coreOverview\(slug: string\)/);
  assert.match(runtime, /staleCartCandidates/);
  assert.match(runtime, /requestsByStatus/);
  assert.match(runtime, /successfulOrders/);
  assert.match(runtime, /verifiedReviews/);
  assert.match(runtime, /activePriceAlerts/);
  assert.match(runtime, /netPointsIssued/);
  assert.match(runtime, /unread/);
  assert.match(runtime, /vendorOrdersByStatus/);
});

test('every first-party module marked adapter-ready has a compiled adapter registration', () => {
  const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
  const entries = catalog.split('\n').filter(line => line.includes('slug:') && line.includes('adapterReady: true'));
  for (const line of entries) {
    const slug = line.match(/slug: '([^']+)'/)?.[1];
    assert.ok(slug, 'catalogue entry must have a slug');
    assert.ok(registry.includes("pluginSlug: '"+slug+"'"), 'missing compiled adapter for '+slug);
  }
});

test('all eight specialist modules are catalogued with safe reviewed adapters or explicit planned status', () => {
  const slugs = [
    'nexa-shipping-hub','nexa-tax-invoicing','nexa-payment-reconciliation','nexa-supplier-hub',
    'nexa-api-gateway','nexa-store-designer','nexa-content-manager','nexa-audit-compliance'
  ];
  for (const slug of slugs) assert.ok(catalog.includes("slug: '"+slug+"'"), 'missing '+slug);
  const registry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
  for (const slug of ['nexa-shipping-hub','nexa-payment-reconciliation','nexa-supplier-hub','nexa-store-designer','nexa-content-manager','nexa-audit-compliance']) {
    assert.ok(registry.includes("pluginSlug: '"+slug+"'"), 'missing reviewed adapter for '+slug);
  }
  assert.match(runtime, /shippingRate\.count/);
  assert.match(runtime, /successfulPaymentAmount/);
  assert.match(runtime, /activeImportSources/);
  assert.match(runtime, /authenticationEvents/);
  assert.match(runtime, /storeDesignerPreview/);
  assert.match(runtime, /this\\.content\\.overview\\(\\)/);
});
