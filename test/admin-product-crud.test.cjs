const test = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, BadRequestException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('admin creates a product only for an approved seller and records initial publication', async () => {
  let created, history;
  const tx = {
    product: {
      create: async args => { created=args; return {id:'product-1'}; },
      findUniqueOrThrow: async () => ({id:'product-1',name:'Test item',status:'ACTIVE'}),
    },
    productModerationHistory: {create: async args => { history=args; }},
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
    new ProductsService(prisma).updateForAdmin('product-1',{name:'Test item',status:'ACTIVE'}),
    error => error instanceof BadRequestException,
  );
});
