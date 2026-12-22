const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, BadRequestException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('admin creates a product only for an approved seller and records initial publication', async () => {
  let created, history, stockAdjustment;
  const tx = {
    product: {
      create: async args => { created=args; return {id:'product-1'}; },
      findUniqueOrThrow: async () => ({id:'product-1',name:'Test item',status:'ACTIVE'}),
    },
    productModerationHistory: {create: async args => { history=args; }},
    productStockAdjustment: {create: async args => { stockAdjustment=args; }},
  };
  const prisma = {
    vendor: {findUnique: async () => ({id:'vendor-1',status:'APPROVED',ownerId:'seller-1'})},
    category: {findUnique: async () => ({id:'category-1'})},
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).createForAdmin('admin-1',{
    vendorId:'vendor-1',name:'Test item',price:2500,stock:8,categoryId:'category-1',status:'ACTIVE',
  });
  assert.equal(result.id,'product-1');
  assert.equal(created.data.vendorId,'vendor-1');
  assert.equal(created.data.status,'ACTIVE');
  assert.equal(history.data.fromStatus,'DRAFT');
  assert.equal(history.data.toStatus,'ACTIVE');
  assert.equal(history.data.changedById,'admin-1');
  assert.deepEqual(stockAdjustment.data, { productId:'product-1', vendorId:'vendor-1', previousStock:0, newStock:8, quantityDelta:8, changedById:'admin-1', actorRole:'ADMIN', reason:'Initial stock entered when product was created by administrator.' });
});

test('admin cannot create a product for a suspended seller', async () => {
  const prisma = {vendor:{findUnique:async()=>({id:'vendor-1',status:'SUSPENDED'})}};
  await assert.rejects(
    new ProductsService(prisma).createForAdmin('admin-1',{vendorId:'vendor-1',name:'Test item',price:2500,stock:8}),
    error => error instanceof ForbiddenException,
  );
});

test('admin product edits cannot bypass the moderation workflow', async () => {
  const prisma = {product:{findUnique:async()=>({id:'product-1',status:'DRAFT'})}};
  await assert.rejects(
    new ProductsService(prisma).updateForAdmin('admin-1','product-1',{name:'Test item',status:'ACTIVE'}),
    error => error instanceof BadRequestException,
  );
});


test('admin stock edits append an auditable adjustment attributed to the administrator', async () => {
  let adjustment;
  const tx = {
    product: {
      updateMany: async args => { assert.equal(args.where.stock, 4); assert.equal(args.data.stock, 9); return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: 'product-1', stock: 9 }),
    },
    productStockAdjustment: { create: async args => { adjustment = args.data; } },
  };
  const prisma = {
    product: { findUnique: async () => ({ id: 'product-1', status: 'ACTIVE', vendorId: 'vendor-1', stock: 4 }) },
    category: { findUnique: async () => ({ id: 'category-1' }) },
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).updateForAdmin('admin-1', 'product-1', { stock: 9, categoryId: 'category-1' });
  assert.equal(result.stock, 9);
  assert.deepEqual(adjustment, {
    productId: 'product-1', vendorId: 'vendor-1', previousStock: 4, newStock: 9,
    quantityDelta: 5, changedById: 'admin-1', actorRole: 'ADMIN',
    reason: 'Administrator product stock adjustment.',
  });
});
