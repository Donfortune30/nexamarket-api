const test = require('node:test');
const assert = require('node:assert/strict');
const { ProductsService } = require('../dist/products/products.service');

test('public reviews and ratings include approved reviews only', async () => {
  const calls=[];
  const prisma={
    product:{findFirst:async()=>({id:'p1'})},
    $transaction:async queries=>Promise.all(queries),
    productReview:{
      findMany:async args=>{calls.push(args);return [];},
      aggregate:async args=>{calls.push(args);return {_avg:{rating:4},_count:{_all:1}};},
    },
  };
  await new ProductsService(prisma).listPublicReviews('p1');
  assert.equal(calls[0].where.status,'APPROVED');
  assert.equal(calls[0].where.verifiedPurchase,true);
  assert.equal(calls[1].where.status,'APPROVED');
  assert.equal(calls[1].where.verifiedPurchase,true);
});

test('admin review moderation is paginated and searchable', async () => {
  let findArgs,countArgs;
  const prisma={
    $transaction:async calls=>Promise.all(calls),
    productReview:{
      findMany:async args=>{findArgs=args;return [];},
      count:async args=>{countArgs=args;return 0;},
    },
  };
  const result=await new ProductsService(prisma).listAdminReviews({q:'phone',status:'HIDDEN',page:'2'});
  assert.equal(findArgs.skip,25);
  assert.equal(findArgs.where.status,'HIDDEN');
  assert.equal(findArgs.where.OR[2].product.name.contains,'phone');
  assert.deepEqual(countArgs.where,findArgs.where);
  assert.equal(result.page,2);
});

test('admin review moderation records audit and customer notification', async () => {
  let updateArgs,historyArgs,notificationArgs;
  const prisma={
    productReview:{findUnique:async()=>({id:'r1',status:'APPROVED',userId:'u1',product:{name:'Phone'}})},
    $transaction:async callback=>callback({
      productReview:{
        updateMany:async args=>{updateArgs=args;return {count:1};},
        findUniqueOrThrow:async()=>({id:'r1',status:'HIDDEN'}),
      },
      productReviewModerationHistory:{create:async args=>{historyArgs=args;}},
      notification:{create:async args=>{notificationArgs=args;}},
    }),
  };
  const result=await new ProductsService(prisma).moderateReview('admin-1','r1',{status:'HIDDEN',note:'Policy violation'});
  assert.equal(updateArgs.data.status,'HIDDEN');
  assert.equal(historyArgs.data.changedById,'admin-1');
  assert.equal(historyArgs.data.note,'Policy violation');
  assert.equal(notificationArgs.data.type,'REVIEW_HIDDEN');
  assert.equal(result.review.status,'HIDDEN');
});
