const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const controller = fs.readFileSync(
  path.join(__dirname, '..', 'src/support/support.controller.ts'),
  'utf8',
);

test('customer support ticket creation, listing and replies require CUSTOMER role', () => {
  for (const [route, method] of [
    ["@Post('tickets')", 'create'],
    ["@Get('tickets')", 'mine'],
    ["@Post('tickets/:id/reply')", 'customerReply'],
  ]) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      controller,
      new RegExp(escaped + '\\s+@Roles\\(UserRole\\.CUSTOMER\\)\\s+' + method + '\\('),
      method,
    );
  }
});

test('vendor and admin support routes keep their own role boundaries', () => {
  assert.match(controller, /@Get\('vendor\/tickets'\)\s+@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Post\('vendor\/tickets\/:id\/reply'\)\s+@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Get\('admin\/tickets'\)\s+@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /@Post\('admin\/tickets\/:id\/reply'\)\s+@Roles\(UserRole\.ADMIN\)/);
});
