import assert from 'node:assert/strict';
import { test } from 'node:test';

test('without a database address the service does not start; with a dead database health says so', async () => {
  const { createApp } = await import('../dist/app.js');
  delete process.env.DATABASE_URL;
  await assert.rejects(createApp(), /DATABASE_URL/);
  process.env.DATABASE_URL = 'postgres://postgres:postgres@127.0.0.1:1/uz3d';
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const r = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(r.statusCode, 503);
  assert.equal((await app.inject({ method: 'GET', url: '/nothing' })).statusCode, 404);
  await app.close();
});

test('with a live database health is ok', {
  skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL is not set',
}, async () => {
  const { createApp } = await import('../dist/app.js');
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const r = await app.inject({ method: 'GET', url: '/health' });
  assert.deepEqual([r.statusCode, r.json()], [200, { ok: true }]);
  await app.close();
});
