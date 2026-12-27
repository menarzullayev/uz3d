// The declared age: given once, under twelve does not play, a teenager grows up by itself.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createApp } from '../dist/app.js';

// the server as its own role, the test's own hands as the superuser
process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');
process.env.TICKET_PRIVATE_KEY = generateKeyPairSync('ed25519')
  .privateKey.export({ format: 'der', type: 'pkcs8' })
  .toString('base64');

let app;
let url;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
before(async () => {
  await db.connect();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
});
after(async () => {
  await app.close();
  await db.end();
});

async function call(route, { body, token, method = 'POST' } = {}) {
  const r = await fetch(url + route, {
    method,
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const guest = async () => (await call('/auth/guest')).body.token;
/** The date of a birthday the database sees as `years` ago, moved by `days`. */
const born = async (years, days = 0) =>
  (
    await rows(
      `select (((now() at time zone 'Asia/Tashkent')::date - make_interval(years => $1::int))::date + $2::int)::text as d`,
      [years, days],
    )
  )[0].d;
const declare = (token, birthDate) => call('/me/age', { token, body: { birthDate } });
const ticketAge = async (token) => {
  const r = await call('/game/ticket', { token });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return JSON.parse(Buffer.from(r.body.ticket.split('.')[0], 'base64url')).age;
};

test('nothing given means the 12+ side; a given date is kept once, with how it was learnt', async () => {
  const token = await guest();
  const me = (await call('/me', { method: 'GET', token })).body;
  assert.deepEqual([me.age, me.declared], ['teen', false]);
  assert.equal(await ticketAge(token), 'teen');

  const r = await declare(token, await born(30));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.age, r.body.declared], ['adult', true]);
  assert.equal(await ticketAge(token), 'adult');
  assert.equal((await declare(token, await born(13))).status, 409);
  const [v] = await rows(
    `select v.method, v.is_adult, count(*) over () as n from iam.age_verification v
     join iam.session s using (account_id) where s.id = $1`,
    [token.split('.')[0]],
  );
  assert.deepEqual([v.method, v.is_adult, v.n], ['self_declared', true, '1']);
});

test('the borders: the eighteenth and twelfth birthdays', async () => {
  const at = async (years, days) => {
    const token = await guest();
    assert.equal((await declare(token, await born(years, days))).status, 200);
    return token;
  };
  assert.equal(await ticketAge(await at(18, 0)), 'adult');
  assert.equal(await ticketAge(await at(18, 2)), 'teen'); // two days: midnight may pass while the test runs
  assert.equal(await ticketAge(await at(12, 0)), 'teen');
  const child = await at(12, 2);
  const r = await call('/game/ticket', { token: child });
  assert.deepEqual([r.status, r.body.message], [403, 'too young']);
  assert.equal((await declare(child, await born(20))).status, 409, 'no second answer');
});

test('a teenager who has grown up plays as an adult', async () => {
  const token = await guest();
  await declare(token, await born(17));
  assert.equal(await ticketAge(token), 'teen');
  await db.query(
    "update iam.account set birth_date = birth_date - interval '1 year' where id = (select account_id from iam.session where id = $1)",
    [token.split('.')[0]],
  );
  assert.equal(await ticketAge(token), 'adult');
});

test('nonsense, strangers and two answers at once', async () => {
  const token = await guest();
  for (const birthDate of ['2020-02-30', '1899-12-31', await born(0, 2), '15.03.2000', '', 7, undefined])
    assert.equal((await declare(token, birthDate)).status, 400, String(birthDate));
  assert.equal((await call('/me/age', { token, body: { birthDate: '2000-01-01', age: 'adult' } })).status, 400);
  assert.equal((await declare('x', '2000-01-01')).status, 401);
  const two = await Promise.all([declare(token, await born(13)), declare(token, await born(40))]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
});
