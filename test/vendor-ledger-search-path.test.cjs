const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '..', 'prisma/migrations/20261223170000_secure_ledger_trigger_search_path/migration.sql'),
  'utf8',
);

test('immutable vendor ledger trigger pins an empty search_path', () => {
  assert.match(migration, /ALTER FUNCTION public\\.prevent_vendor_ledger_mutation\\(\\)\\s+SET search_path = '';/);
});
