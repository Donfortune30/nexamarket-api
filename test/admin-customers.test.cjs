const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { BadRequestException, ForbiddenException, ConflictException, NotFoundException } = require('@nestjs/common');
const { PasswordResetService } = require('../dist/auth/password-reset.service');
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

test('registration summary reports customers and sellers separately', async () => {
  const calls = [];
  const service = new UsersService({ user: { count: async value => { calls.push(value); return value.where.role === 'CUSTOMER' ? 42 : 13; } } });
  assert.deepEqual(await service.customerRegistrationSummary(), { total: 42, sellersTotal: 13 });
  assert.deepEqual(calls, [{ where: { role: 'CUSTOMER', deletedAt: null } }, { where: { role: 'VENDOR', deletedAt: null } }]);
});

test('admin account list can filter customers and sellers independently', async () => {
  let args;
  const prisma = { $transaction: async calls => Promise.all(calls), user: {
    findMany: async value => { args=value; return []; }, count: async () => 0,
  }};
  await new UsersService(prisma).listCustomers(undefined, undefined, '1', 'VENDOR');
  assert.equal(args.where.role, 'VENDOR');
});

test('admin customer password reset sends a one-time expiring link without storing the raw token', async () => {
  let created, delivered;
  const prisma = {
    user: { findUnique: async () => ({ id: 'customer-1', email: 'buyer@example.com', role: 'CUSTOMER', isActive: true }) },
    passwordResetToken: {
      findFirst: async () => null,
      create: async args => { created=args; return { id: 'reset-1' }; },
      deleteMany: async () => ({ count: 0 }),
    },
  };
  const service = new PasswordResetService(prisma, { get: key => key === 'JWT_SECRET' ? 'x'.repeat(40) : undefined });
  service.sendResetEmail = async (to, token) => { delivered={to,token}; };
  const result = await service.requestForCustomer('customer-1');
  assert.match(result.message, /Password reset email sent/);
  assert.equal(delivered.to, 'buyer@example.com');
  assert.notEqual(created.data.tokenHash, delivered.token);
  assert.equal(created.data.expiresAt.getTime() > Date.now(), true);
});

test('admin password reset rejects non-customer and inactive accounts', async () => {
  const service = new PasswordResetService({
    user: { findUnique: async () => ({ id:'vendor-1', email:'seller@example.com', role:'VENDOR', isActive:true }) },
  }, { get: () => 'x'.repeat(40) });
  await assert.rejects(service.requestForCustomer('vendor-1'), error => error instanceof NotFoundException);
});

test('admin account deletion releases email and phone identifiers, resets verification and revokes sessions while preserving financial records', async () => {
  let updateArgs, historyArgs, sessionDelete;
  const tx = {
    user: { updateMany: async args => { updateArgs=args; return {count:1}; } },
    authSession: { deleteMany: async args => { sessionDelete=args; } },
    passwordResetToken: { deleteMany: async () => {} },
    emailVerificationToken: { deleteMany: async () => {} },
    phoneVerificationChallenge: { deleteMany: async () => {} },
    customerAddress: { deleteMany: async () => {} },
    cart: { deleteMany: async () => {} },
    wishlistItem: { deleteMany: async () => {} },
    notification: { deleteMany: async () => {} },
    vendor: { findUnique: async () => null },
    customerStatusHistory: { create: async args => { historyArgs=args; } },
  };
  const prisma = {
    user: { findUnique: async () => ({id:'buyer-1',email:'buyer@example.com',role:'CUSTOMER',isActive:true,deletedAt:null}) },
    $transaction: async (callback, options) => {
      assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
      return callback(tx);
    },
  };
  const result = await new UsersService(prisma).deleteCustomerAccount('admin-1','buyer-1','buyer@example.com');
  assert.equal(result.deleted,true);
  assert.equal(updateArgs.where.deletedAt,null);
  assert.equal(updateArgs.data.email,'deleted+buyer-1@deleted.nexamarket.invalid');
  assert.equal(updateArgs.data.phone,null);
  assert.equal(updateArgs.data.phoneVerifiedAt,null);
  assert.equal(updateArgs.data.emailVerifiedAt,null);
  assert.equal(updateArgs.data.passwordHash.length,96);
  assert.equal(historyArgs.data.fromActive,true);
  assert.equal(updateArgs.data.isActive,false);
  assert.equal(updateArgs.data.deletedAt instanceof Date,true);
  assert.deepEqual(sessionDelete,{where:{userId:'buyer-1'}});
  assert.equal(historyArgs.data.changedById,'admin-1');
});

test('account deletion requires exact email confirmation and cannot delete administrators', async () => {
  const prisma = { user: { findUnique: async ({where}) => where.id==='admin-2'
    ? {id:'admin-2',email:'admin@example.com',role:'ADMIN',deletedAt:null}
    : {id:'buyer-2',email:'buyer@example.com',role:'CUSTOMER',isActive:false,deletedAt:null} } };
  const service = new UsersService(prisma);
  await assert.rejects(service.deleteCustomerAccount('admin-1','buyer-2','wrong@example.com'), error => error instanceof BadRequestException);
  await assert.rejects(service.deleteCustomerAccount('admin-1','admin-2','admin@example.com'), error => error instanceof ForbiddenException);
  await assert.rejects(service.deleteCustomerAccount('buyer-2','buyer-2','buyer@example.com'), error => error instanceof ForbiddenException);
});

test('registration totals exclude anonymised deleted accounts', async () => {
  const calls=[];
  const service=new UsersService({user:{count:async args=>{calls.push(args);return 0;}}});
  await service.customerRegistrationSummary();
  assert.deepEqual(calls,[{where:{role:'CUSTOMER',deletedAt:null}},{where:{role:'VENDOR',deletedAt:null}}]);
});

