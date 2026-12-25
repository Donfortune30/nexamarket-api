const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('API binds to Render PORT on all IPv4 interfaces', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/main.ts'), 'utf8');
  assert.ok(source.includes('Number(process.env.PORT) || 10000'));
  assert.ok(source.includes("await app.listen(port, '0.0.0.0')"));
});
