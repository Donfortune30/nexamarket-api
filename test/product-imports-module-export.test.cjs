const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('ProductImportsModule exports ProductImportsService for plugin runtime injection', () => {
  const moduleSource = fs.readFileSync('src/product-imports/product-imports.module.ts', 'utf8');
  const pluginModule = fs.readFileSync('src/marketplace-plugins/marketplace-plugins.module.ts', 'utf8');
  assert.match(moduleSource, /exports:\[CjSupplierService,ProductImportsService\]/);
  assert.match(pluginModule, /imports:\[ProductImportsModule/);
});
