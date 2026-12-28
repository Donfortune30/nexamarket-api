const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const controller = fs.readFileSync(
  path.join(__dirname, '..', 'src/products/products.controller.ts'),
  'utf8',
);

test('creating product questions and reviews requires CUSTOMER role', () => {
  for (const [route, method] of [
    ["@Post(':id/questions')", 'createQuestion'],
    ["@Post(':id/reviews')", 'saveReview'],
  ]) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      controller,
      new RegExp(escaped + '\\s+@Roles\\(UserRole\\.CUSTOMER\\)\\s+' + method + '\\('),
      method,
    );
  }
});
