const test = require('node:test');
const assert = require('node:assert/strict');
const { NewsletterService } = require('../dist/newsletter/newsletter.service');

test('newsletter subscription normalizes email and records consent event', async () => {
  let upsertArgs, eventArgs;
  const prisma = {
    newsletterSubscription: {
      findUnique: async () => null,
      upsert: async args => { upsertArgs=args; return {id:'sub-1',status:'SUBSCRIBED'}; },
    },
    $transaction: async callback => callback({
      newsletterSubscription: { upsert: async args => { upsertArgs=args; return {id:'sub-1',status:'SUBSCRIBED'}; } },
      newsletterSubscriptionEvent: { create: async args => { eventArgs=args; } },
    }),
  };
  const result = await new NewsletterService(prisma).subscribe({email:'  PERSON@Example.com ',firstName:'Ada',consent:true});
  assert.equal(upsertArgs.where.email,'person@example.com');
  assert.equal(upsertArgs.create.source,'website');
  assert.equal(eventArgs.data.action,'SUBSCRIBED');
  assert.equal(result.status,'SUBSCRIBED');
});

test('newsletter admin listing supports status and pagination', async () => {
  let findArgs, countArgs;
  const prisma = {
    $transaction: async calls => Promise.all(calls),
    newsletterSubscription: {
      findMany: async args => {findArgs=args;return [];},
      count: async args => {countArgs=args;return 0;},
    },
  };
  const result = await new NewsletterService(prisma).list('example','UNSUBSCRIBED','2');
  assert.equal(findArgs.skip,25);
  assert.equal(findArgs.where.status,'UNSUBSCRIBED');
  assert.equal(findArgs.where.OR[0].email.contains,'example');
  assert.deepEqual(countArgs.where,findArgs.where);
  assert.equal(result.page,2);
});

test('newsletter status changes are audited by administrator', async () => {
  let updateArgs, eventArgs;
  const prisma = {
    newsletterSubscription: {findUnique:async()=>({id:'sub-1',status:'SUBSCRIBED'})},
    $transaction: async callback => callback({
      newsletterSubscription: {update:async args=>{updateArgs=args;return {id:'sub-1',status:'UNSUBSCRIBED'};}},
      newsletterSubscriptionEvent: {create:async args=>{eventArgs=args;}},
    }),
  };
  const result = await new NewsletterService(prisma).updateStatus('admin-1','sub-1',{status:'UNSUBSCRIBED',note:'User request'});
  assert.equal(updateArgs.data.status,'UNSUBSCRIBED');
  assert.equal(eventArgs.data.changedById,'admin-1');
  assert.equal(eventArgs.data.note,'User request');
  assert.equal(result.subscription.status,'UNSUBSCRIBED');
});


test('newsletter administrator cannot fabricate consent or resubscribe a contact', async () => {
  let writes = 0;
  const prisma = {
    newsletterSubscription: { findUnique: async () => ({ id: 'sub-1', status: 'UNSUBSCRIBED' }) },
    $transaction: async () => { writes += 1; },
  };
  await assert.rejects(
    () => new NewsletterService(prisma).updateStatus('admin-1', 'sub-1', { status: 'SUBSCRIBED' }),
    error => error.status === 400 && /public signup form/.test(error.message),
  );
  assert.equal(writes, 0);
});
