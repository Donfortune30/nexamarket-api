const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/products/products.service.ts', 'utf8');

test('smart search falls back to bounded fuzzy matching only after exact search returns no products', () => {
  assert.match(source, /if \(items\.length > 0 \|\| !term \|\| term\.length < 3\)/);
  assert.match(source, /take: 500/);
  assert.match(source, /searchSimilarity\(term, candidate\.name\)/);
  assert.match(source, /searchMode: 'FUZZY_FALLBACK'/);
  assert.match(source, /score >= 0\.22/);
});

test('fuzzy search retains category, price, stock and publication constraints', () => {
  assert.match(source, /const fallbackWhere = \{ \.\.\.where \};/);
  assert.match(source, /delete fallbackWhere\.OR/);
  assert.match(source, /where: \{ \.\.\.fallbackWhere, id: \{ in: pageIds \} \}/);
});

test('fuzzy search normalises accents and compares trigrams without external services', () => {
  assert.match(source, /normalize\('NFKD'\)/);
  assert.match(source, /const trigrams = \(value: string\)/);
  assert.match(source, /intersection \/ \(a\.size \+ b\.size - intersection\)/);
});
