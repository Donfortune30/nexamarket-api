const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
const { OrdersService } = require('../dist/orders/orders.service');

test('admin orders search across related records and paginates beyond the first page', async () => {
  let findArgs, countArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    order: {
      findMany: async args => { findArgs=args; return [{id:'order-26'}]; },
      count: async args => { countArgs=args; return 51; },
    },
  };
  const result = await new OrdersService(prisma).listForAdmin({status:'PROCESSING',query:'Port Harcourt',page:'3',limit:'20'});
  assert.equal(findArgs.skip,40);
  assert.equal(findArgs.take,20);
  assert.deepEqual(findArgs.include.payment.select, { id: true, status: true, provider: true, amount: true, currency: true, verifiedAt: true, attempts: { select: { id: true, providerRef: true, providerChannel: true, status: true, amount: true, currency: true, verifiedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } } });
  assert.deepEqual(findArgs.include.operationalCases.include.history.orderBy, { createdAt: 'asc' });
  assert.equal(findArgs.where.status,'PROCESSING');
  assert.ok(findArgs.where.AND[0].OR.some(rule => rule.shippingAddress?.path?.[0] === 'city'));
  assert.deepEqual(countArgs.where,findArgs.where);
  assert.deepEqual(result,{items:[{id:'order-26'}],total:51,page:3,limit:20,pages:3});
});

test('admin order pagination rejects invalid page and page size', async () => {
  const service = new OrdersService({});
  await assert.rejects(service.listForAdmin({page:'0'}), error => error instanceof BadRequestException);
  await assert.rejects(service.listForAdmin({limit:'101'}), error => error instanceof BadRequestException);
});

test('admin order search is optional and returns the first page by default', async () => {
  let findArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    order: {
      findMany: async args => {findArgs=args;return [];},
      count: async () => 0,
    },
  };
  const result = await new OrdersService(prisma).listForAdmin({status:'ALL'});
  assert.equal(findArgs.skip,0);
  assert.equal(findArgs.take,25);
  assert.equal(findArgs.where.AND,undefined);
  assert.equal(result.pages,1);
});


test('admin order filters constrain payment state and inclusive UTC calendar dates', async () => {
  let findArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    order: {
      findMany: async args => { findArgs = args; return []; },
      count: async () => 0,
    },
  };
  await new OrdersService(prisma).listForAdmin({
    status: 'ALL', paymentStatus: 'SUCCESS', from: '2026-12-01', to: '2026-12-03',
  });
  assert.deepEqual(findArgs.where.payment, { is: { status: 'SUCCESS' } });
  assert.deepEqual(findArgs.where.createdAt, {
    gte: new Date('2026-12-01T00:00:00.000Z'),
    lt: new Date('2026-12-04T00:00:00.000Z'),
  });
});

test('admin order filters reject invalid payment state and malformed or reversed dates', async () => {
  const service = new OrdersService({});
  await assert.rejects(service.listForAdmin({ paymentStatus: 'NOT_A_STATUS' }), error => error instanceof BadRequestException);
  await assert.rejects(service.listForAdmin({ from: '2026-02-30' }), error => error instanceof BadRequestException);
  await assert.rejects(service.listForAdmin({ from: '2026-12-10', to: '2026-12-09' }), error => error instanceof BadRequestException);
});

test('admin order records include safe Paystack attempt history for reconciliation', async () => {
  let findArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    order: {
      findMany: async args => { findArgs = args; return []; },
      count: async () => 0,
    },
  };
  await new OrdersService(prisma).listForAdmin({ status: 'ALL' });
  assert.deepEqual(findArgs.include.payment.select.attempts, {
    select: { id: true, providerRef: true, providerChannel: true, status: true, amount: true, currency: true, verifiedAt: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  assert.equal(findArgs.include.payment.select.attempts.select.providerData, undefined);
});
