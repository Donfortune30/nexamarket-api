const test = require('node:test');
const assert = require('node:assert/strict');
const { ProductsService } = require('../dist/products/products.service');
const { CartService } = require('../dist/cart/cart.service');

test('public product detail query excludes products before scheduled publication', async () => {
  let args;
  const prisma = { product: { findFirst: async value => { args = value; return null; } } };
  await assert.rejects(new ProductsService(prisma).getPublicById('scheduled-product'));
  assert.ok(args.where.OR.some(rule => rule.publishAt?.lte instanceof Date));
});

test('public review reads exclude products before scheduled publication', async () => {
  let args;
  const prisma = { product: { findFirst: async value => { args = value; return null; } } };
  await assert.rejects(new ProductsService(prisma).listPublicReviews('scheduled-product'));
  assert.ok(args.where.OR.some(rule => rule.publishAt?.lte instanceof Date));
});

test('cart item updates reject products before scheduled publication', async () => {
  let args;
  const prisma = {
    cart: { findUnique: async () => ({ id: 'cart-1' }) },
    product: { findFirst: async value => { args = value; return null; } },
  };
  await assert.rejects(new CartService(prisma).update('customer-1', 'scheduled-product', 1));
  assert.ok(args.where.OR.some(rule => rule.publishAt?.lte instanceof Date));
});
