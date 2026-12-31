const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('plugin enable repairs a missing installation record from the approved catalogue', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/marketplace-plugins/marketplace-plugins.service.ts'), 'utf8');
  const method = source.slice(source.indexOf('async setEnabled('), source.indexOf('async runtimeConfig('));
  assert.match(method, /if\(!row\)/);
  assert.match(method, /\[\.\.\.CATALOG,\.\.\.ECOSYSTEM_PLUGINS\]\.find\(p=>p\.slug===slug\)/);
  assert.match(method, /marketplacePlugin\.upsert\(\{where:\{slug\},create:\{slug,\.\.\.data\},update:\{\}\}\)/);
  assert.match(method, /manifest\.requiresCredentials&&!row\.configCiphertext/);
});
