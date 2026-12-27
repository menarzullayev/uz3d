import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import { SCHEMA } from '../dist/db.gen.js';

const live = process.env.TEST_DATABASE_URL;
assert.ok(live, 'run through `pnpm test`, which starts the database');

async function health(databaseUrl) {
  const { createApp } = await import('../dist/app.js');
  process.env.DATABASE_URL = databaseUrl;
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const r = await app.inject({ method: 'GET', url: '/health' });
  const missing = await app.inject({ method: 'GET', url: '/nothing' });
  await app.close();
  assert.equal(missing.statusCode, 404);
  return [r.statusCode, r.json().ok ?? false];
}

test('without a database address the service does not start; with a dead database health says so', async () => {
  const { createApp } = await import('../dist/app.js');
  delete process.env.DATABASE_URL;
  await assert.rejects(createApp(), /DATABASE_URL/);
  assert.deepEqual(await health('postgres://postgres:postgres@127.0.0.1:1/uz3d'), [503, false]);
});

test('health is ok only when the database has the migrations this code needs', async () => {
  assert.deepEqual(await health(live), [200, true]);
  if (process.env.TEST_API_DATABASE_URL)
    assert.deepEqual(await health(process.env.TEST_API_DATABASE_URL), [200, true], 'and its own role sees them');

  const admin = new pg.Client({ connectionString: live });
  await admin.connect();
  await admin.query('drop database if exists behind with (force)'); // a kept TEST_DATABASE_URL is reused
  await admin.query('create database behind');
  await admin.end();
  const url = new URL(live);
  url.pathname = '/behind';
  assert.deepEqual(await health(url.href), [503, false], 'never migrated');

  const behind = new pg.Client({ connectionString: url.href });
  await behind.connect();
  await behind.query('create table public.schema_migration (version text primary key)');
  await behind.query("insert into public.schema_migration values ('0001_baseline')");
  assert.deepEqual(await health(url.href), [503, false], 'one migration short');
  await behind.query('insert into public.schema_migration values ($1)', [SCHEMA]);
  assert.deepEqual(await health(url.href), [200, true], 'up to date');
  await behind.query("insert into public.schema_migration values ('9999_later')");
  assert.deepEqual(await health(url.href), [200, true], 'a newer database is fine');
  await behind.end();
});

test('the committed table types are those of the migrated database', () => {
  const api = path.join(import.meta.dirname, '..');
  execFileSync(process.execPath, [path.join(api, 'scripts/types.mjs'), '--check'], {
    env: { ...process.env, TEST_DATABASE_URL: live },
    stdio: 'pipe',
  });
});
