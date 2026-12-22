const test = require('node:test');
const assert = require('node:assert/strict');
const { ProductsService } = require('../dist/products/products.service');

test('public catalogue can filter seller-selected display sections', async () => {
  let query;
  const prisma = {
    product: {
      findMany: async args => { query = args; return []; },
      count: async () => 0,
    },
    $transaction: async operations => Promise.all(operations),
  };
  await new ProductsService(prisma).listPublic({ displaySection: 'NEW_ARRIVAL' });
  assert.equal(query.where.displaySection, 'NEW_ARRIVAL');
  assert.ok(query.where.AND.some(part => part.OR?.some(rule => rule.publishAt === null || rule.publishAt?.lte instanceof Date)));
});

test('public catalogue rejects unknown seller display sections', async () => {
  const prisma = { $transaction: async operations => Promise.all(operations), product: { findMany: async () => [], count: async () => 0 } };
  await assert.rejects(new ProductsService(prisma).listPublic({ displaySection: 'ADMIN_FEATURED' }), /Invalid product display section/);
});
