const test = require('node:test');
const assert = require('node:assert/strict');
const { securityHeaders } = require('../dist/security/security-headers.middleware');

function invoke(request) {
  const headers = {};
  let nextCalled = false;
  securityHeaders(request, { setHeader: (name, value) => { headers[name] = value; } }, () => { nextCalled = true; });
  return { headers, nextCalled };
}

test('API responses receive defensive browser security headers', () => {
  const { headers, nextCalled } = invoke({ secure: false, headers: {} });
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(headers['X-Permitted-Cross-Domain-Policies'], 'none');
  assert.equal(headers['Strict-Transport-Security'], undefined);
  assert.equal(nextCalled, true);
});

test('HSTS is enabled when TLS terminates at the trusted Render proxy', () => {
  const { headers } = invoke({ secure: false, headers: { 'x-forwarded-proto': 'https' } });
  assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains');
});

test('HSTS is not enabled for plain HTTP requests', () => {
  const { headers } = invoke({ secure: false, headers: { 'x-forwarded-proto': 'http' } });
  assert.equal(headers['Strict-Transport-Security'], undefined);
});
