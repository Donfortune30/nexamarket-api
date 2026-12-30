const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('public storefront plugin registry exposes only enabled storefront metadata', () => {
  const controller = fs.readFileSync(path.join(root, 'src/marketplace-plugins/storefront-plugins.controller.ts'), 'utf8');
  const service = fs.readFileSync(path.join(root, 'src/marketplace-plugins/marketplace-plugins.service.ts'), 'utf8');
  assert.match(controller, /@Controller\('storefront\/plugins'\)/);
  assert.match(controller, /@Public\(\)/);
  assert.match(service, /async storefrontRegistry\(\)/);
  assert.match(service, /status:MarketplacePluginStatus\.ENABLED/);
  assert.match(service, /surfaces\.includes\('STOREFRONT'\)/);
  assert.match(service, /return \[\{slug:row\.slug,name:definition\.name,version:row\.version,surfaces,implementationStatus:/);
  assert.doesNotMatch(service.slice(service.indexOf('async storefrontRegistry'),service.indexOf('async submitDeveloperPlugin')), /configCiphertext|runtimeConfig/);
});
