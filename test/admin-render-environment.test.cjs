const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

test('Render environment manager is registered behind global admin auth and role guards', () => {
  const app = read('src/app.module.ts');
  const controller = read('src/render-environment/render-environment.controller.ts');
  assert.match(app, /RenderEnvironmentModule/);
  assert.match(controller, /@Controller\('admin\/integrations\/render'\)/);
  assert.match(controller, /@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /@Put\('connection'\)/);
});

test('Render API key is encrypted at rest and never returned by status', () => {
  const service = read('src/render-environment/render-environment.service.ts');
  assert.match(service, /aes-256-gcm/);
  assert.match(service, /token_ciphertext/);
  assert.match(service, /connectedAt/);
  assert.doesNotMatch(service, /return\s*\{[^}]*token\s*:/);
});

test('environment variable updates are per-key and restricted to known NexaMarket services', () => {
  const service = read('src/render-environment/render-environment.service.ts');
  assert.match(service, /RENDER_SERVICES/);
  assert.match(service, /\/env-vars\/' \+ encodeURIComponent\(variable\)/);
  assert.match(service, /method: 'PUT'/);
  assert.match(service, /method: 'DELETE'/);
  assert.doesNotMatch(service, /\/env-vars\?[^']*method: 'PUT'/);
});

test('audit events record action and key name without storing secret values', () => {
  const service = read('src/render-environment/render-environment.service.ts');
  assert.match(service, /admin_render_environment_audit/);
  assert.match(service, /variable_key/);
  assert.doesNotMatch(service, /variable_value|secret_value/i);
});


test('Render environment manager maps the Admin Console and Storefront to their actual service IDs', () => {
  const service = read('src/render-environment/render-environment.service.ts');
  assert.match(service, /srv-dcij21ou01pc73d2gic0', name: 'NexaMarket Admin Console', kind: 'Admin'/);
  assert.match(service, /srv-dcjdpo2fngtc73deokcg', name: 'NexaMarket Storefront', kind: 'Web'/);
  assert.doesNotMatch(service, /srv-dcjdpo2fngtc73deokcg', name: 'NexaMarket Admin Console'/);
  assert.doesNotMatch(service, /srv-dcij21ou01pc73d2gic0', name: 'NexaMarket Storefront'/);
});

test('Render connection reports invalid keys separately from missing workspace permissions', () => {
  const service = read('src/render-environment/render-environment.service.ts');
  assert.match(service, /response\.status === 401/);
  assert.match(service, /response\.status === 403/);
  assert.match(service, /Services: Read permission/);
});
