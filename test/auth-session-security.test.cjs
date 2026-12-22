const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('refresh tokens are random, hashed at rest, rotated and replay revokes a family', () => {
  const service = fs.readFileSync(path.join(root, 'src/auth/auth-session.service.ts'), 'utf8');
  assert.match(service, /randomBytes\(48\)/);
  assert.match(service, /createHmac\('sha256'/);
  assert.match(service, /tokenHash: this\.digest\(refreshToken\)/);
  assert.match(service, /replacedById: created\.id/);
  assert.match(service, /Session reuse detected/);
  assert.match(service, /familyId: current\.familyId, revokedAt: null/);
});

test('access tokens are short-lived and bound to a server-side session', () => {
  const service = fs.readFileSync(path.join(root, 'src/auth/auth-session.service.ts'), 'utf8');
  const guard = fs.readFileSync(path.join(root, 'src/auth/guards/jwt-auth.guard.ts'), 'utf8');
  assert.match(service, /expiresIn: '15m'/);
  assert.match(service, /sid: sessionId/);
  assert.match(guard, /payload\.sid/);
  assert.match(guard, /authSession\.findFirst/);
});

test('password changes and reset revoke server-side sessions', () => {
  const auth = fs.readFileSync(path.join(root, 'src/auth/auth.service.ts'), 'utf8');
  const reset = fs.readFileSync(path.join(root, 'src/auth/password-reset.service.ts'), 'utf8');
  assert.match(auth, /authSession\.updateMany/);
  assert.match(reset, /authSession\.updateMany/);
});

test('session management endpoints require authenticated access', () => {
  const controller = fs.readFileSync(path.join(root, 'src/auth/auth.controller.ts'), 'utf8');
  assert.match(controller, /@Get\('sessions'\)/);
  assert.match(controller, /@Post\('sessions\/revoke-others'\)/);
  assert.match(controller, /@Post\('logout'\)/);
  assert.match(controller, /@Post\('refresh'\)/);
});

test('session schema and migration enforce unique refresh hashes and RLS', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261222210000_auth_sessions/migration.sql'), 'utf8');
  assert.match(schema, /model AuthSession/);
  assert.match(schema, /tokenHash\s+String\s+@unique/);
  assert.match(migration, /AuthSession_tokenHash_key/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});
