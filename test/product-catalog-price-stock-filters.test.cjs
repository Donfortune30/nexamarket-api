const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

function setup() {
  let findArgs;
  const prisma = {
    product: {
      findMany: async args => { findArgs = args; return []; },
      count: async () => 0,
    },
    $transaction: async operations => Promise.all(operations),
  };
  return { service: new ProductsService(prisma), getFindArgs: () => findArgs };
}

test('public catalog applies inclusive price bounds and in-stock filter together', async () => {
  const { service, getFindArgs } = setup();
  const result = await service.listPublic({ minPrice: '1000', maxPrice: '5000', inStockOnly: 'true' });
  assert.deepEqual(getFindArgs().where.price, { gte: 1000, lte: 5000 });
  assert.deepEqual(getFindArgs().where.stock, { gt: 0 });
  assert.equal(result.total, 0);
});

test('public catalog supports one-sided price bounds and disables stock-only filter', async () => {
  const { service, getFindArgs } = setup();
  await service.listPublic({ minPrice: '0', inStockOnly: 'false' });
  assert.deepEqual(getFindArgs().where.price, { gte: 0 });
  assert.equal(getFindArgs().where.stock, undefined);
});

test('public catalog rejects malformed, negative and reversed price ranges', async () => {
  for (const query of [
    { minPrice: 'abc' },
    { maxPrice: '-1' },
    { minPrice: '500', maxPrice: '100' },
  ]) {
    const { service } = setup();
    await assert.rejects(service.listPublic(query), error => error instanceof BadRequestException);
  }
});

test('public catalog rejects unsupported in-stock filter values', async () => {
  const { service } = setup();
  await assert.rejects(service.listPublic({ inStockOnly: 'yes' }), error => error instanceof BadRequestException);
});
