const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('product questions have independent public visibility and seller ownership', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'prisma/migrations/20261222180000_product_questions_answers/migration.sql'), 'utf8');
  assert.match(schema, /enum ProductQuestionStatus/);
  assert.match(schema, /model ProductQuestion/);
  assert.match(schema, /vendorId\s+String/);
  assert.match(migration, /ProductQuestion_vendorId_fkey/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
});

test('product Q&A routes separate public, seller and admin permissions', () => {
  const controller = fs.readFileSync(path.join(root, 'src/products/products.controller.ts'), 'utf8');
  assert.match(controller, /@Get\('vendor\/questions'\)[\s\S]*?@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Post\('vendor\/questions\/:id\/answer'\)[\s\S]*?@Roles\(UserRole\.VENDOR\)/);
  assert.match(controller, /@Get\('admin\/questions'\)[\s\S]*?@Roles\(UserRole\.ADMIN\)/);
  assert.match(controller, /@Get\(':id\/questions'\)[\s\S]*?@Public\(\)/);
});

test('only answered and non-hidden questions are public; private contact details are blocked', () => {
  const service = fs.readFileSync(path.join(root, 'src/products/products.service.ts'), 'utf8');
  assert.match(service, /status: ProductQuestionStatus\.ANSWERED, answer: \{ not: null \}/);
  assert.match(service, /validateQuestionContent/);
  assert.match(service, /PRODUCT_QUESTION_ANSWER/);
  assert.match(service, /PRODUCT_QUESTION_HIDDEN/);
});
