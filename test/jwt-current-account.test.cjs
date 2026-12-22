const test = require('node:test');
const assert = require('node:assert/strict');
const { UnauthorizedException } = require('@nestjs/common');
const { JwtAuthGuard } = require('../dist/auth/guards/jwt-auth.guard');

function contextFor(request) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => request }),
  };
}

function guardFor(account) {
  const request = { headers: { authorization: 'Bearer valid-token' } };
  const prisma = { user: { findUnique: async () => account }, authSession: { findFirst: async () => ({ id: 'session-1' }) } };
  const jwt = { verifyAsync: async () => ({ sub: 'user-1', role: 'ADMIN', sid: 'session-1', ver: 0 }) };
  const reflector = { getAllAndOverride: () => false };
  return { guard: new JwtAuthGuard(jwt, reflector, prisma), request };
}

test('authenticated request uses the current database role, not a stale JWT role', async () => {
  const { guard, request } = guardFor({ id: 'user-1', role: 'CUSTOMER', isActive: true });
  assert.equal(await guard.canActivate(contextFor(request)), true);
  assert.deepEqual(request.user, { id: 'user-1', role: 'CUSTOMER', sid: 'session-1' });
});

test('disabled accounts are rejected immediately even when their JWT remains valid', async () => {
  const { guard, request } = guardFor({ id: 'user-1', role: 'ADMIN', isActive: false });
  await assert.rejects(guard.canActivate(contextFor(request)), error =>
    error instanceof UnauthorizedException && error.message.includes('unavailable'),
  );
});

test('deleted accounts are rejected even when their JWT remains valid', async () => {
  const { guard, request } = guardFor(null);
  await assert.rejects(guard.canActivate(contextFor(request)), UnauthorizedException);
});

test('public routes do not require a token or database lookup', async () => {
  let lookups = 0;
  const request = { headers: {} };
  const guard = new JwtAuthGuard(
    { verifyAsync: async () => { throw new Error('should not run'); } },
    { getAllAndOverride: () => true },
    { user: { findUnique: async () => { lookups++; return null; } }, authSession: { findFirst: async () => null } },
  );
  assert.equal(await guard.canActivate(contextFor(request)), true);
  assert.equal(lookups, 0);
});

test('temporary account database failures are not misreported as invalid credentials', async () => {
  const failure = new Error('database unavailable');
  const request = { headers: { authorization: 'Bearer valid-token' } };
  const guard = new JwtAuthGuard(
    { verifyAsync: async () => ({ sub: 'user-1', role: 'ADMIN', sid: 'session-1', ver: 0 }) },
    { getAllAndOverride: () => false },
    { user: { findUnique: async () => { throw failure; } }, authSession: { findFirst: async () => null } },
  );
  await assert.rejects(guard.canActivate(contextFor(request)), error => error === failure);
});
