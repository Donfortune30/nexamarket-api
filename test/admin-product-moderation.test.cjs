const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { ConflictException, ForbiddenException } = require('@nestjs/common');
const { ProductsService } = require('../dist/products/products.service');

test('admin catalogue search is paginated and filters listing status', async () => {
  let findArgs, countArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    product: {
      findMany: async args => { findArgs=args; return []; },
      count: async args => { countArgs=args; return 0; },
    },
  };
  const result = await new ProductsService(prisma).listAdminModeration({q:'phone',status:'ACTIVE',page:'2',limit:'10'});
  assert.equal(findArgs.skip,10);
  assert.equal(findArgs.take,10);
  assert.equal(findArgs.where.status,'ACTIVE');
  assert.equal(findArgs.where.OR[0].name.contains,'phone');
  assert.deepEqual(countArgs.where,findArgs.where);
  assert.equal(result.page,2);
});

test('admin cannot publish a listing while its seller is not approved', async () => {
  const prisma = { product: { findUnique: async () => ({
    id:'product-1',name:'Test item',status:'ARCHIVED',vendorId:'vendor-1',
    vendor:{status:'SUSPENDED',ownerId:'seller-1'},
  })}};
  await assert.rejects(
    new ProductsService(prisma).moderateProduct('admin-1','product-1',{status:'ACTIVE'}),
    error => error instanceof ForbiddenException,
  );
});

test('archiving a product atomically updates status, writes audit history and notifies seller', async () => {
  let update, history, notification;
  const tx = {
    product: {
      updateMany: async args => {update=args;return {count:1};},
      findUniqueOrThrow: async () => ({id:'product-1',name:'Test item',status:'ARCHIVED'}),
    },
    productModerationHistory: {create: async args => {history=args;}},
    notification: {create: async args => {notification=args;}},
  };
  const prisma = {
    product: {findUnique: async () => ({
      id:'product-1',name:'Test item',status:'ACTIVE',vendorId:'vendor-1',
      vendor:{status:'APPROVED',ownerId:'seller-1'},
    })},
    $transaction: async (callback,options) => {
      assert.equal(options.isolationLevel,Prisma.TransactionIsolationLevel.Serializable);
      return callback(tx);
    },
  };
  const result = await new ProductsService(prisma).moderateProduct('admin-1','product-1',{status:'ARCHIVED',note:'Policy violation'});
  assert.equal(result.product.status,'ARCHIVED');
  assert.equal(update.where.status,'ACTIVE');
  assert.equal(update.data.status,'ARCHIVED');
  assert.equal(history.data.fromStatus,'ACTIVE');
  assert.equal(history.data.toStatus,'ARCHIVED');
  assert.equal(history.data.changedById,'admin-1');
  assert.equal(notification.data.userId,'seller-1');
  assert.equal(notification.data.type,'PRODUCT_MODERATED_ARCHIVED');
});

test('restoring a product records the transition and notifies its seller', async () => {
  let history, notification;
  const tx = {
    product: {
      updateMany: async () => ({count:1}),
      findUniqueOrThrow: async () => ({id:'product-1',name:'Test item',status:'ACTIVE'}),
    },
    productModerationHistory: {create: async args => {history=args;}},
    notification: {create: async args => {notification=args;}},
  };
  const prisma = {
    product: {findUnique: async () => ({
      id:'product-1',name:'Test item',status:'DRAFT',vendorId:'vendor-1',
      images:['https://cdn.example.com/1.jpg','https://cdn.example.com/2.jpg','https://cdn.example.com/3.jpg'],
      vendor:{status:'APPROVED',ownerId:'seller-1'},
    })},
    $transaction: async callback => callback(tx),
  };
  const result = await new ProductsService(prisma).moderateProduct('admin-1','product-1',{status:'ACTIVE'});
  assert.equal(result.product.status,'ACTIVE');
  assert.equal(history.data.fromStatus,'DRAFT');
  assert.equal(history.data.toStatus,'ACTIVE');
  assert.equal(notification.data.type,'PRODUCT_MODERATED_RESTORED');
});

test('stale product moderation does not write history or notifications', async () => {
  let historyWrites=0, notificationWrites=0;
  const tx = {
    product: {updateMany: async () => ({count:0}),findUniqueOrThrow: async () => null},
    productModerationHistory: {create: async () => {historyWrites++;}},
    notification: {create: async () => {notificationWrites++;}},
  };
  const prisma = {
    product: {findUnique: async () => ({
      id:'product-1',name:'Test item',status:'ACTIVE',vendorId:'vendor-1',
      vendor:{status:'APPROVED',ownerId:'seller-1'},
    })},
    $transaction: async callback => callback(tx),
  };
  await assert.rejects(
    new ProductsService(prisma).moderateProduct('admin-1','product-1',{status:'ARCHIVED'}),
    error => error instanceof ConflictException,
  );
  assert.equal(historyWrites,0);
  assert.equal(notificationWrites,0);
});
