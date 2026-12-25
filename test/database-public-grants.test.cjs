const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('public grants are revoked when Supabase API roles exist, without breaking local PostgreSQL CI', () => {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'prisma/migrations/20261225140000_revoke_public_table_grants/migration.sql'), 'utf8');
  for (const role of ['anon', 'authenticated']) {
    assert.match(migration, new RegExp("rolname = '" + role + "'"));
    assert.match(migration, new RegExp('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ' + role));
    assert.match(migration, new RegExp('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ' + role));
    assert.match(migration, new RegExp('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM ' + role));
    assert.match(migration, new RegExp('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ' + role));
  }
});
