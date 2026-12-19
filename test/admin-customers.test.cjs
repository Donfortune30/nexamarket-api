const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { ForbiddenException, ConflictException } = require('@nestjs/common');
const { UsersService } = require('../dist/users/users.service');

test('customer listing is paginated, excludes administrators and searches safe fields', async () => {
  let findArgs;
  let countArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    user: {
      findMany: async args => { findArgs=args; return []; },
      count: async args => { countArgs=args; return 0; },
    },
  };
  const result = await new UsersService(prisma).listCustomers('ada', 'ACTIVE', '2');
  assert.equal(findArgs.skip, 25);
  assert.equal(findArgs.take, 25);
  assert.deepEqual(findArgs.where.role.in, ['CUSTOMER','VENDOR']);
  assert.equal(findArgs.where.isActive, true);
  assert.equal(findArgs.where.OR[0].email.contains, 'ada');
  assert.deepEqual(countArgs.where, findArgs.where);
  assert.equal(result.page, 2);
});

test('administrator cannot suspend their own account', async () => {
  const service = new UsersService({});
  await assert.rejects(service.changeCustomerStatus('admin-1','admin-1',{status:'SUSPENDED'}),
    error => error instanceof ForbiddenException);
});

test('administrator accounts cannot be changed through customer management', async () => {
  const prisma = { user: { findUnique: async () => ({id:'admin-2',role:'ADMIN',isActive:true}) } };
  await assert.rejects(new UsersService(prisma).changeCustomerStatus('admin-1','admin-2',{status:'SUSPENDED'}),
    error => error instanceof ForbiddenException);
});

test('suspension atomically disables login, writes audit history and notifies customer', async () => {
  let userUpdate, history, notification;
  const tx = {
    user: {
      updateMany: async args => {userUpdate=args;return {count:1};},
      findUniqueOrThrow: async () => ({id:'customer-1',email:'buyer@example.com',firstName:'Ada',lastName:'Buyer',role:'CUSTOMER',isActive:false}),
    },
    customerStatusHistory: {create: async args => {history=args;}},
    notification: {create: async args => {notification=args;}},
  };
  const prisma = {
    user: {findUnique: async () => ({id:'customer-1',role:'CUSTOMER',isActive:true,email:'buyer@example.com'})},
    $transaction: async (callback,options) => {
      assert.equal(options.isolationLevel,Prisma.TransactionIsolationLevel.Serializable);
      return callback(tx);
    },
  };
  const result = await new UsersService(prisma).changeCustomerStatus('admin-1','customer-1',{status:'SUSPENDED',note:'Abuse report'});
  assert.equal(result.user.isActive,false);
  assert.equal(userUpdate.where.isActive,true);
  assert.equal(userUpdate.data.isActive,false);
  assert.equal(history.data.fromActive,true);
  assert.equal(history.data.toActive,false);
  assert.equal(history.data.changedById,'admin-1');
  assert.equal(notification.data.type,'ACCOUNT_SUSPENDED');
});

test('reactivation restores account access and records the transition', async () => {
  let history, notification;
  const tx = {
    user: {
      updateMany: async () => ({count:1}),
      findUniqueOrThrow: async () => ({id:'customer-1',email:'buyer@example.com',firstName:'Ada',lastName:'Buyer',role:'CUSTOMER',isActive:true}),
    },
    customerStatusHistory: {create: async args => {history=args;}},
    notification: {create: async args => {notification=args;}},
  };
  const prisma = {
    user: {findUnique: async () => ({id:'customer-1',role:'CUSTOMER',isActive:false,email:'buyer@example.com'})},
    $transaction: async callback => callback(tx),
  };
  const result = await new UsersService(prisma).changeCustomerStatus('admin-1','customer-1',{status:'ACTIVE'});
  assert.equal(result.user.isActive,true);
  assert.equal(history.data.fromActive,false);
  assert.equal(history.data.toActive,true);
  assert.equal(notification.data.type,'ACCOUNT_REACTIVATED');
});

test('stale account status updates are rejected without writing audit history', async () => {
  let historyWrites=0;
  const tx = {
    user: {updateMany: async () => ({count:0}),findUniqueOrThrow: async () => null},
    customerStatusHistory: {create: async () => {historyWrites++;}},
    notification: {create: async () => {}},
  };
  const prisma = {
    user: {findUnique: async () => ({id:'customer-1',role:'CUSTOMER',isActive:true,email:'buyer@example.com'})},
    $transaction: async callback => callback(tx),
  };
  await assert.rejects(new UsersService(prisma).changeCustomerStatus('admin-1','customer-1',{status:'SUSPENDED'}),
    error => error instanceof ConflictException);
  assert.equal(historyWrites,0);
});
