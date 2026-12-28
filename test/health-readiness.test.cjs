const test = require('node:test');
const assert = require('node:assert/strict');
const { ServiceUnavailableException } = require('@nestjs/common');
const { HealthController } = require('../dist/health.controller');

test('readiness reports success only when the database responds', async () => {
  let query;
  const controller = new HealthController({
    $queryRaw: async value => { query = value; return [{ '?column?': 1 }]; },
  });
  const result = await controller.getHealth();
  assert.deepEqual(result, {
    status: 'ok',
    service: 'nexamarket-api',
    version: '0.1.0',
    dependencies: { database: 'connected' },
  });
  assert.equal(typeof query, 'object');
});

test('readiness returns 503-safe response when the database is unavailable', async () => {
  const controller = new HealthController({
    $queryRaw: async () => { throw new Error('database connection refused'); },
  });
  await assert.rejects(controller.getHealth(), error => {
    assert.ok(error instanceof ServiceUnavailableException);
    assert.equal(error.getStatus(), 503);
    assert.deepEqual(error.getResponse(), {
      status: 'not_ready',
      service: 'nexamarket-api',
      dependencies: { database: 'unavailable' },
    });
    return true;
  });
});

test('liveness remains healthy independently of database connectivity', () => {
  const controller = new HealthController({ $queryRaw: async () => { throw new Error('offline'); } });
  assert.deepEqual(controller.getLiveness(), {
    status: 'ok',
    service: 'nexamarket-api',
    version: '0.1.0',
  });
});
