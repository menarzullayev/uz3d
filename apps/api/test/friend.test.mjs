// A friend's link: the page sends its code with the ticket, and the game puts the newcomer beside its maker.
import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { after, before, test } from 'node:test';
import { signingKey } from '@uz3d/game/ticket';
import pg from 'pg';
import { ticketIdentify } from '../../game/src/identify.ts';
import { startServer } from '../../game/src/server.ts';
import { connect } from '../../game/test/client.ts';
import { accounts, friendLink, keptSession } from '../../web/src/net/ticket.ts';
import { createApp } from '../dist/app.js';
import { Privacy } from '../dist/privacy.js';

process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');
process.env.TICKET_PRIVATE_KEY = generateKeyPairSync('ed25519')
  .privateKey.export({ format: 'der', type: 'pkcs8' })
  .toString('base64');
process.env.API_GUEST_LIMIT = '1000';

const START = [0, 0.6, 0, 0];
const THERE = [500, 0.6, 700, 0];
let app;
let url;
let game;
/** Accounts the game puts away from the start, so that "beside them" is a place of its own. */
const away = new Set();
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;

before(async () => {
  await db.connect();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 16, city: 'test', spawn: START },
    identify: ticketIdentify(createPublicKey(signingKey(process.env.TICKET_PRIVATE_KEY))),
    features: [{ name: 'away', spawn: async (who) => (away.has(who.account) ? THERE : undefined) }],
  });
});
after(async () => {
  await game.stop();
  await app.close();
  await db.end();
});

const post = async (route, token, body, from) => {
  const r = await fetch(url + route, {
    method: 'POST',
    headers: {
      ...(from && { 'x-forwarded-for': from }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => undefined) };
};
const storage = () => {
  const saved = new Map();
  return {
    saved,
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  };
};
/** A guest, said to be of age unless told otherwise. */
async function guest(birthDate = '1990-01-01') {
  const { token } = (await post('/auth/guest')).body;
  if (birthDate) await post('/me/age', token, { birthDate });
  const [{ account_id }] = await rows('select account_id from iam.session where id = $1', [token.split('.')[0]]);
  return { token, account: account_id };
}
const invite = async (who) => (await post('/game/invite', who.token)).body.code;
const unused = async (maker) =>
  (await rows('select count(*)::int as n from social.invite where account_id = $1 and uses = 0', [maker.account]))[0].n;
/** Comes into the game with a ticket; where one appears. */
async function enter(ticket) {
  const c = await connect(game.port);
  c.hello(ticket);
  const w = await c.welcome();
  return { at: [w.spawn[0], w.spawn[2]], close: () => c.ws.close() };
}
const arrive = async (who, friend) => {
  const r = await post('/game/ticket', who.token, { friend });
  assert.equal(r.status, 201);
  const line = await enter(r.body.ticket);
  line.close();
  return [r.body.friend, ...line.at];
};
const beside = [THERE[0] + 4, THERE[2]];

test('a friend arrives beside the one who sent the link, and the link works once', async () => {
  const host = await guest();
  away.add(host.account);
  const line = await enter((await post('/game/ticket', host.token)).body.ticket);
  const code = await invite(host);
  assert.match(code, /^[A-Za-z0-9_-]{22}$/);
  assert.equal((await rows('select count(*)::int as n from social.invite where code = $1', [code]))[0].n, 0, 'hashed');

  // the maker cannot spend it on themselves
  assert.equal((await post('/game/ticket', host.token, { friend: code })).body.friend, 'gone');
  assert.equal(await unused(host), 1);

  assert.deepEqual(await arrive(await guest(), code), ['near', ...beside]);
  assert.deepEqual(await arrive(await guest(), code), ['gone', 0, 0]);
  line.close();
});

test('a link waits for the age to be said, lasts an hour, and a block keeps it shut', async () => {
  const host = await guest();
  away.add(host.account);
  const line = await enter((await post('/game/ticket', host.token)).body.ticket);
  const code = await invite(host);

  const newcomer = await guest(null);
  assert.deepEqual((await arrive(newcomer, code))[0], 'age');
  assert.equal(await unused(host), 1);
  await post('/me/age', newcomer.token, { birthDate: '1990-01-01' });
  assert.deepEqual(await arrive(newcomer, code), ['near', ...beside]);

  const teen = await guest('2012-01-01');
  assert.equal((await arrive(teen, await invite(host)))[0], 'gone');

  // the holder reads the ticket: the maker's account is not in it
  const reader = await guest();
  const { ticket } = (await post('/game/ticket', reader.token, { friend: await invite(host) })).body;
  const said = JSON.parse(Buffer.from(ticket.split('.')[0], 'base64url'));
  assert.ok(said.near);
  assert.ok(!JSON.stringify(said).includes(host.account));

  // kept out by a block, either way round: answered like anybody, and the code is spent for nobody
  const spent = await unused(host);
  const blocked = await guest();
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [host.account, blocked.account]);
  assert.deepEqual(await arrive(blocked, await invite(host)), ['near', 0, 0]);
  const blocker = await guest();
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [blocker.account, host.account]);
  assert.deepEqual(await arrive(blocker, await invite(host)), ['near', 0, 0]);
  assert.equal(await unused(host), spent);

  const old = await invite(host);
  await db.query("update social.invite set created_at = now() - interval '61 minutes' where account_id = $1", [
    host.account,
  ]);
  assert.deepEqual(await arrive(await guest(), old), ['gone', 0, 0]);
  line.close();
});

test('blocking somebody closes the links handed out before, and a link does not keep an idle guest', async () => {
  const [host, other] = [await guest(), await guest()];
  const code = await invite(host);
  // one already used goes too
  await db.query('update social.invite set uses = 1 where account_id = $1', [host.account]);
  const unspent = await invite(host);
  const [{ public_code }] = await rows('select public_code from iam.account where id = $1', [other.account]);
  assert.equal((await post(`/blocks/${public_code}`, host.token)).status, 204);
  assert.equal((await rows('select 1 from social.invite where account_id = $1', [host.account])).length, 0);
  assert.equal((await arrive(await guest(), code))[0], 'gone');
  assert.equal((await arrive(await guest(), unspent))[0], 'gone');

  const idle = await guest();
  await invite(idle);
  await db.query("update iam.account set created_at = now() - interval '31 days', last_seen_at = null where id = $1", [
    idle.account,
  ]);
  await app.get(Privacy).sweep();
  assert.equal((await rows('select 1 from iam.account where id = $1', [idle.account])).length, 0);
});

test('only adults make a link, and not many at once', async () => {
  const teen = await guest('2012-01-01');
  assert.equal((await post('/game/invite', teen.token)).status, 403);
  assert.equal((await post('/game/invite')).status, 401);
  const host = await guest();
  for (let i = 0; i < 10; i++) assert.equal((await post('/game/invite', host.token)).status, 201);
  assert.equal((await post('/game/invite', host.token)).status, 429);
});

test('one subscriber with many networks makes only so many links, and the export does not say who came', async () => {
  // 30 accounts with 10 links each, every one from a /64 of its own inside one /48
  let first;
  for (let n = 0; n < 30; n++) {
    const who = await guest();
    first ??= who;
    for (let i = 0; i < 10; i++)
      assert.equal((await post('/game/invite', who.token, undefined, `2001:db8:5:${n}::1`)).status, 201);
  }
  const more = await guest();
  assert.equal((await post('/game/invite', more.token, undefined, '2001:db8:5:ff::1')).status, 429);
  assert.equal((await post('/game/invite', more.token, undefined, '2001:db8:6::1')).status, 201);

  const data = await fetch(`${url}/me/export`, { headers: { authorization: `Bearer ${first.token}` } });
  const { friendLinks } = await data.json();
  assert.equal(friendLinks.length, 10);
  assert.deepEqual(Object.keys(friendLinks[0]), ['createdAt']);
});

test('the page takes the code from the address, tidies it, and drops it once answered', async () => {
  const host = await guest();
  away.add(host.account);
  const line = await enter((await post('/game/ticket', host.token)).body.ticket);
  const code = await invite(host);
  const window_ = storage();
  const local = storage();
  const tidied = [];
  let asked = 0;
  const open = (address, yes = true) =>
    friendLink(
      new URL(address),
      () => window_,
      (rest) => tidied.push(rest),
      () => ++asked > 0 && yes,
    );
  // refused: nothing is kept
  assert.equal(open(`https://game.test/#d=${code}`, false).code(), undefined);
  assert.equal(window_.saved.size, 0);
  tidied.length = 0;
  open(`https://game.test/?tier=low#d=${code}`);
  assert.deepEqual(tidied, ['/?tier=low']);
  // the address bar is tidy now: a reload still has the code, until the service has answered
  const link = open('https://game.test/?tier=low');
  const ticket = await accounts(
    url,
    keptSession(() => local),
    fetch,
    undefined,
    link,
  )();
  // a newcomer has said no age yet
  assert.equal(link.code(), code);
  const first = await enter(ticket);
  first.close();
  await post('/me/age', local.getItem('uz3d.session'), { birthDate: '1990-01-01' });
  const next = await enter(
    await accounts(
      url,
      keptSession(() => local),
      fetch,
      undefined,
      link,
    )(),
  );
  assert.deepEqual(next.at, beside);
  next.close();
  assert.equal(link.code(), undefined);
  assert.equal(window_.saved.size, 0);
  assert.equal(open('https://game.test/#d=<script>').code(), undefined);
  assert.equal(asked, 2, 'only a code is asked about, and once');
  line.close();
});
