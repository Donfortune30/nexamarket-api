const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const contract = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-developer.contract.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.controller.ts'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.service.ts'), 'utf8');
const adapterRegistry = fs.readFileSync(path.join(root, 'src/marketplace-plugins/plugin-adapter.registry.ts'), 'utf8');
const runtimeService = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugin-runtime.service.ts'), 'utf8');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261229230000_plugin_execution_audit/migration.sql'), 'utf8');
const submissionMigration = fs.readFileSync(path.join(root, 'prisma/migrations/20261229233000_plugin_submission_review/migration.sql'), 'utf8');

test('plugin manifest contract constrains versions, ids, actions and capabilities', () => {
  assert.match(contract, /schemaVersion: '1\.0'/);
  assert.match(contract, /const SEMVER =/);
  assert.match(contract, /const SLUG =/);
  assert.match(contract, /CAPABILITIES/);
  assert.match(contract, /unique lowercase action slugs/);
});

test('plugin execution requires an action and its declared least-privilege capability', () => {
  assert.match(runtime, /declaredActions\.includes\(action\)/);
  assert.match(runtime, /declaredCapabilities\.includes\(requiredCapability\)/);
  assert.match(runtime, /private requiredCapability\(/);
});

test('plugin developer endpoints are admin-scoped and execution history is exposed', () => {
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /developer\/validate-manifest/);
  assert.match(controller, /developer\/sdk/);
  assert.match(controller, /:slug\/executions/);
});

test('plugin executions have durable indexed audit storage', () => {
  assert.match(schema, /model MarketplacePluginExecution/);
  assert.match(migration, /CREATE TABLE "MarketplacePluginExecution"/);
  assert.match(migration, /MarketplacePluginExecution_pluginSlug_createdAt_idx/);
});

test('external adapter submissions require validated manifests and expose an admin review workflow', () => {
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /developer\/submissions/);
  assert.match(controller, /developerSubmissions\(@Query\('status'\)/);
  assert.match(service, /validateNexaPluginManifest/);
  assert.match(service, /manifest\.kind!=='EXTERNAL'/);
  assert.match(service, /adapterReference/);
  assert.match(service, /registered adapter reference/);
  assert.match(schema, /model MarketplacePluginSubmission/);
  assert.match(schema, /MarketplacePluginSubmissionStatus/);
  assert.match(submissionMigration, /CREATE TABLE "MarketplacePluginSubmission"/);
  assert.match(submissionMigration, /MarketplacePluginSubmission_pluginSlug_manifestVersion_key/);
});

test('plugin approvals and runtime are bound to compiled, reviewed adapter registrations', () => {
  assert.match(adapterRegistry, /REGISTERED_PLUGIN_ADAPTERS/);
  assert.match(adapterRegistry, /getRegisteredPluginAdapterByReference/);
  assert.match(service, /getRegisteredPluginAdapterByReference/);
  assert.match(service, /registered\.pluginSlug!==row\.pluginSlug/);
  assert.match(runtimeService, /getRegisteredPluginAdapterBySlug\(slug\)/);
  assert.match(runtimeService, /No verified runtime adapter is registered/);
});


test('Printful adapter is compiled, configured and exposes bounded catalogue discovery actions', () => {
  const printful = fs.readFileSync(path.join(root, 'src/marketplace-plugins/printful-supplier.service.ts'), 'utf8');
  assert.ok(adapterRegistry.includes('suppliers.printful'));
  assert.ok(adapterRegistry.includes("pluginSlug: 'printful'"));
  assert.match(service, /slug:'printful'.*adapterReady:true/);
  assert.match(runtimeService, /case 'printful'/);
  assert.match(runtimeService, /action==='stores'/);
  assert.match(runtimeService, /action==='products'/);
  assert.match(runtimeService, /action==='product'/);
  assert.ok(printful.includes('https://api.printful.com'));
  assert.ok(printful.includes('AbortSignal.timeout'));
  assert.ok(printful.includes('429'));
  assert.ok(printful.includes("Authorization: 'Bearer '"));
});


test('Printful adapter exposes bounded discovery of products already synced to the merchant store', () => {
  const printful = fs.readFileSync(path.join(root, 'src/marketplace-plugins/printful-supplier.service.ts'), 'utf8');
  assert.match(printful, /storeProductsEndpointAvailable/);
  assert.match(printful, /store\/products\?offset=0&limit=1&status=all/);
  assert.match(printful, /async storeProducts\(/);
  assert.match(printful, /store\/products\?/);
  assert.match(printful, /async storeProduct\(/);
  assert.match(printful, /store\/products\/' \+ id/);
  assert.match(runtimeService, /action==='store-products'/);
  assert.match(runtimeService, /action==='store-product'/);
  assert.match(runtimeService, /\['stores','store-products','store-product'\]\.includes\(action\).*supplier\.catalogue/);
  assert.match(service, /'store-products','store-product'/);
});
