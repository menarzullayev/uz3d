// Accounts and sessions against a real database, real HTTP and a real game server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import path from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { ticketIdentify } from '../../game/src/identify.ts';
import { startServer } from '../../game/src/server.ts';
import { connect } from '../../game/test/client.ts';
import { accounts, keptSession } from '../../web/src/net/ticket.ts';
import { createApp } from '../dist/app.js';

const live = process.env.TEST_DATABASE_URL;
assert.ok(live, 'run through `pnpm test`, which starts the database');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const env = {
  DATABASE_URL: process.env.TEST_API_DATABASE_URL,
  TICKET_PRIVATE_KEY: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  API_CORS_ORIGINS: 'http://game.test',
  API_GUEST_LIMIT: '8',
};
Object.assign(process.env, env);

let app;
let url;
let game;
const db = new pg.Client({ connectionString: live });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
const start = async () => {
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
};
before(async () => {
  await db.connect();
  await start();
  game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 10, city: 'test', spawn: [0, 0.6, 0, 0] },
    identify: ticketIdentify(publicKey),
  });
});
after(async () => {
  await game.stop();
  await app.close();
  await db.end();
});

let address = 0;
/** Every call comes from a new address unless one is given, so the guest limit does not get in the way. */
async function call(method, route, { token, ip = `203.0.113.${++address}`, headers = {} } = {}) {
  const r = await fetch(url + route, {
    method,
    headers: { 'x-forwarded-for': ip, ...(token && { authorization: `Bearer ${token}` }), ...headers },
  });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : undefined };
}
const guest = async () => {
  const r = await call('POST', '/auth/guest');
  assert.equal(r.status, 201);
  return r.body;
};
const sessionId = (token) => token.split('.')[0];

test('a guest gets an account, a player and a session whose secret is not stored', async () => {
  const r = await call('POST', '/auth/guest');
  assert.equal(r.status, 201);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const { token, account } = r.body;
  assert.match(token, /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
  assert.match(account.code, /^[2-9A-HJKMNP-Z]{10}$/);
  assert.deepEqual([account.state, account.age], ['guest', 'teen']);
  const [s] = await rows(
    `select s.refresh_hash, s.ip, a.public_code, a.state, p.display_name, g.id as player
     from iam.session s join iam.account a on a.id = s.account_id
     join iam.profile p on p.account_id = a.id join game.player g on g.account_id = a.id where s.id = $1`,
    [sessionId(token)],
  );
  assert.deepEqual([s.public_code, s.state, s.display_name, s.ip], [account.code, 'guest', account.name, null]);
  assert.equal(s.refresh_hash, createHash('sha256').update(token.split('.')[1]).digest('hex'));
  assert.deepEqual((await call('GET', '/me', { token })).body, account);
});

test('anything but a live token of an open account is refused', async () => {
  const mine = await guest();
  const other = await guest();
  const [id, secret] = mine.token.split('.');
  const bad = [
    undefined,
    'x',
    `${id}.`,
    `${id}.${'A'.repeat(43)}`,
    `${sessionId(other.token)}.${secret}`,
    `00000000-0000-0000-0000-000000000000.${secret}`,
    `' or 1=1 --.${secret}`,
    `${mine.token}x`,
    'x'.repeat(8000),
  ];
  for (const token of bad) assert.equal((await call('GET', '/me', { token })).status, 401, String(token).slice(0, 60));
  assert.equal((await call('POST', '/game/ticket', {})).status, 401);
  assert.equal((await call('POST', '/auth/logout', {})).status, 401);
  assert.equal((await call('GET', '/me', { token: mine.token })).status, 200, 'guessing does not end a session');

  await db.query("update iam.session set expires_at = now() - interval '1 second' where id = $1", [id]);
  assert.equal((await call('GET', '/me', { token: mine.token })).status, 401, 'expired');
  await db.query(
    "update iam.account set state = 'suspended' where id = (select account_id from iam.session where id = $1)",
    [sessionId(other.token)],
  );
  assert.equal((await call('GET', '/me', { token: other.token })).status, 403, 'suspended');
  assert.equal((await call('POST', '/game/ticket', { token: other.token })).status, 403);
});

test('logout ends that session only, and use keeps a session alive', async () => {
  const a = await guest();
  const b = await guest();
  assert.equal((await call('POST', '/auth/logout', { token: a.token })).status, 204);
  assert.equal((await call('GET', '/me', { token: a.token })).status, 401);
  await db.query("update iam.session set expires_at = now() + interval '1 day' where id = $1", [sessionId(b.token)]);
  assert.equal((await call('GET', '/me', { token: b.token })).status, 200);
  const [s] = await rows("select expires_at > now() + interval '89 days' as long from iam.session where id = $1", [
    sessionId(b.token),
  ]);
  assert.equal(s.long, true);
});

test('a ticket from the API opens the game server, once', async () => {
  const me = await guest();
  const r = await call('POST', '/game/ticket', { token: me.token });
  assert.equal(r.status, 201);
  assert.equal(r.body.expiresIn, 60);
  const first = await connect(game.port);
  first.hello(r.body.ticket);
  await first.welcome();
  for (const token of [r.body.ticket, me.token]) {
    const c = await connect(game.port); // used already, and the session token itself is not a ticket
    c.hello(token);
    await c.error('bad-token');
  }
  first.ws.close();
});

test("the browser client's account: kept between visits, renewed when ended, nothing when closed", async () => {
  const saved = new Map();
  const storage = {
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  };
  const ip = '198.51.100.99';
  const browser = (u, init) =>
    fetch(u, { ...init, headers: { ...init.headers, origin: 'http://game.test', 'x-forwarded-for': ip } });
  const visit = () =>
    accounts(
      url,
      keptSession(() => storage),
      browser,
    )();
  const enter = async (ticket) => {
    const c = await connect(game.port);
    c.hello(ticket);
    await c.welcome();
    c.ws.close();
  };
  const accountsBefore = (await rows('select count(*)::int as n from iam.account'))[0].n;
  // two windows opened at once on the first visit, taking turns as a browser's locks make them
  let turn = Promise.resolve();
  const locks = {
    request: (_, f) => {
      const run = turn.then(f);
      turn = run.catch(() => {});
      return run;
    },
  };
  const windows = [
    accounts(
      url,
      keptSession(() => storage),
      browser,
      locks,
    ),
    accounts(
      url,
      keptSession(() => storage),
      browser,
      locks,
    ),
  ];
  await Promise.all(windows.map((w) => w()));
  assert.equal((await rows('select count(*)::int as n from iam.account'))[0].n, accountsBefore + 1);
  await enter(await visit());
  const first = saved.get('uz3d.session');
  await enter(await visit());
  assert.equal(saved.get('uz3d.session'), first, 'the same account on the next visit');

  await db.query('update iam.session set revoked_at = now() where id = $1', [sessionId(first)]);
  await enter(await windows[0]());
  const second = saved.get('uz3d.session');
  assert.notEqual(second, first);
  await enter(await windows[1]());
  assert.equal(saved.get('uz3d.session'), second, 'the other window takes the new session, not one of its own');

  // the session of a real sign-in ends: no guest takes its place, or money and home would seem gone
  await db.query(
    "update iam.account set state = 'active' where id = (select account_id from iam.session where id = $1)",
    [sessionId(second)],
  );
  await enter(await visit());
  await db.query('update iam.session set revoked_at = now() where id = $1', [sessionId(second)]);
  const people = async () => (await rows('select count(*)::int as n from iam.account'))[0].n;
  const known = await people();
  assert.equal(await visit(), false);
  assert.equal(await windows[0](), false, 'also the next time');
  assert.equal(await people(), known);
  // signing in again puts a session back
  await db.query('update iam.session set revoked_at = null where id = $1', [sessionId(second)]);
  saved.set('uz3d.session', second);
  await enter(await visit());

  await db.query(
    "update iam.account set state = 'suspended' where id = (select account_id from iam.session where id = $1)",
    [sessionId(second)],
  );
  assert.equal(await visit(), null);
  assert.equal(saved.get('uz3d.session'), second, 'no new account instead of a closed one');

  const refused = () => {
    throw new Error('storage is off');
  };
  await enter(await accounts(url, keptSession(refused), browser)());

  // storage too full for the mark: the memory of the page still knows
  const full = new Map();
  const tight = {
    ...storage,
    getItem: (k) => full.get(k) ?? null,
    setItem: (k, v) => (k === 'uz3d.session' ? full.set(k, v) : refused()),
    removeItem: (k) => full.delete(k),
  };
  const page = accounts(
    url,
    keptSession(() => tight),
    browser,
  );
  await enter(await page());
  const own = full.get('uz3d.session');
  await db.query(
    "update iam.account set state = 'active' where id = (select account_id from iam.session where id = $1)",
    [sessionId(own)],
  );
  await enter(await page());
  await db.query('update iam.session set revoked_at = now() where id = $1', [sessionId(own)]);
  assert.equal(await page(), false);

  // a service that does not say whether it is a guest marks nobody
  const silent = async (u, init) => {
    const r = await browser(u, init);
    if (!u.endsWith('/game/ticket') || !r.ok) return r;
    const { ticket } = await r.json();
    return new Response(JSON.stringify({ ticket }), { status: 201 });
  };
  saved.clear();
  await enter(
    await accounts(
      url,
      keptSession(() => storage),
      silent,
    )(),
  );
  assert.equal(saved.has('uz3d.signed-in'), false);
  assert.equal(
    await accounts(
      'http://127.0.0.1:1',
      keptSession(() => storage),
    )(),
    undefined,
    'no service',
  );
});

test('a session outlives a restart of the API', async () => {
  const me = await guest();
  await app.close();
  await start();
  assert.equal((await call('GET', '/me', { token: me.token })).status, 200);
});

test('a guest is created whole or not at all, and the error says nothing', async () => {
  const count = async () => (await rows('select count(*)::int as n from iam.account'))[0].n;
  const before = await count();
  await db.query(`create function public.refuse() returns trigger language plpgsql as
    $$ begin raise exception 'secret detail'; end $$;
    create trigger refuse before insert on game.player for each row execute function public.refuse()`);
  try {
    const r = await call('POST', '/auth/guest');
    assert.equal(r.status, 500);
    assert.doesNotMatch(JSON.stringify(r.body), /secret detail|player/);
    assert.equal(await count(), before);
  } finally {
    await db.query('drop trigger refuse on game.player; drop function public.refuse()');
  }
});

test('new guests are limited by network', async () => {
  const from = async (ip) => (await call('POST', '/auth/guest', { ip })).status;
  for (let i = 0; i < 8; i++) assert.equal(await from('198.51.100.7'), 201);
  assert.equal(await from('198.51.100.7'), 429);
  assert.equal(await from('198.51.100.8'), 201, 'another address');
  assert.equal(await from('192.0.2.1, 198.51.100.7'), 429, 'a made up first hop does not help');
  for (let i = 0; i < 8; i++) assert.equal(await from(`2001:db8:1:2::${i + 1}`), 201);
  assert.equal(await from('2001:db8:1:2:ffff:ffff:ffff:ffff'), 429, 'the same /64');
});

test('a whole IPv6 /48 has a limit of its own', async () => {
  const from = async (ip) => (await call('POST', '/auth/guest', { ip })).status;
  for (let net = 1; net <= 10; net++)
    for (let i = 1; i <= 8; i++) assert.equal(await from(`2001:db8:aaaa:${net}::${i}`), 201);
  assert.equal(await from('2001:db8:aaaa:99::1'), 429);
  assert.equal(await from('2001:db8:bbbb:99::1'), 201);
});

test('another site cannot make guests through its visitors', async () => {
  const from = async (origin) => (await call('POST', '/auth/guest', { headers: { origin } })).status;
  assert.equal(await from('http://evil.test'), 403);
  assert.equal(await from('null'), 403);
  assert.equal(await from('http://game.test'), 201);
});

test('the address a proxy names is believed only from a proxy that is trusted', async () => {
  process.env.API_REQUEST_LIMIT = '2';
  // the calls come from 127.0.0.1, which is not the proxy named here
  process.env.API_TRUST_PROXY = '192.0.2.1';
  await app.close();
  await start();
  try {
    const statuses = [];
    for (const ip of ['192.0.2.91', '192.0.2.92', '192.0.2.93'])
      statuses.push((await call('GET', '/health', { ip })).status);
    assert.deepEqual(statuses, [200, 200, 429], 'a made-up header buys no new allowance');
  } finally {
    delete process.env.API_REQUEST_LIMIT;
    delete process.env.API_TRUST_PROXY;
    await app.close();
    await start();
  }
});

test('one address cannot flood the API', async () => {
  process.env.API_REQUEST_LIMIT = '5';
  await app.close();
  await start();
  try {
    const ip = '192.0.2.77';
    for (let i = 0; i < 5; i++) assert.equal((await call('GET', '/health', { ip })).status, 200);
    assert.equal((await call('GET', '/health', { ip })).status, 429);
    assert.equal((await call('GET', '/me', { ip })).status, 429, 'every route');
    assert.equal((await call('GET', '/health')).status, 200, 'others go on');
  } finally {
    delete process.env.API_REQUEST_LIMIT;
    await app.close();
    await start();
  }
});

test('only listed origins may read answers from a browser', async () => {
  const ask = async (origin) =>
    (
      await fetch(`${url}/me`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
      })
    ).headers.get('access-control-allow-origin');
  assert.equal(await ask('http://game.test'), 'http://game.test');
  assert.equal(await ask('http://evil.test'), null);
});

test('without a ticket key guests still work and the ticket says why not', async () => {
  delete process.env.TICKET_PRIVATE_KEY;
  await app.close();
  await start();
  const me = await guest();
  const r = await call('POST', '/game/ticket', { token: me.token });
  assert.equal(r.status, 503);
  assert.match(r.body.message, /no ticket key/);
  Object.assign(process.env, env);
  await app.close();
  await start();
});

test('a killed API leaves only whole accounts, and they still log in', async () => {
  const run = async () => {
    const child = spawn(process.execPath, [path.join(import.meta.dirname, '../dist/main.js')], {
      env: { ...process.env, ...env, API_PORT: '0', API_GUEST_LIMIT: '100000' },
    });
    const address = await new Promise((ok, no) => {
      child.stdout.on('data', (d) => {
        const m = /api on (\S+)/.exec(d);
        if (m) ok(m[1].replace('[::1]', '127.0.0.1'));
      });
      child.on('exit', (code) => no(new Error(`the API stopped: ${code}`)));
    });
    return { child, address };
  };
  const first = await run();
  const tokens = [];
  const flood = Array.from({ length: 300 }, async () => {
    const r = await fetch(`${first.address}/auth/guest`, { method: 'POST' });
    const { token } = await r.json();
    // under load some are turned away for want of a database connection; only a made account counts
    if (!token) return;
    tokens.push(token);
    // by now the other connections of the pool are in the middle of theirs
    if (tokens.length === 5) first.child.kill('SIGKILL');
  });
  const results = await Promise.allSettled(flood);
  assert.ok(
    first.child.killed && results.some((r) => r.status === 'rejected'),
    'the kill came while requests were running',
  );

  const [half] = await rows(`select count(*)::int as n from iam.account a
    where not exists (select from iam.profile p where p.account_id = a.id)
       or not exists (select from game.player g where g.account_id = a.id)
       or not exists (select from iam.session s where s.account_id = a.id)`);
  assert.equal(half.n, 0);
  const second = await run();
  try {
    const r = await fetch(`${second.address}/me`, { headers: { authorization: `Bearer ${tokens[0]}` } });
    assert.equal(r.status, 200);
  } finally {
    second.child.kill('SIGKILL');
  }
});

test('no large network takes more than a third of the new guests of all', async () => {
  process.env.API_GUEST_LIMIT_ALL = '9';
  await app.close();
  await start();
  try {
    const from = async (ip) => (await call('POST', '/auth/guest', { ip })).status;
    const one = ['2001:db8:1::1', '2001:db8:2::1', '2001:db8:3::1', '2001:db8:4::1'];
    const statuses = [];
    for (const ip of one) statuses.push(await from(ip));
    assert.deepEqual(statuses, [201, 201, 201, 429], 'four /48 of one /32');
    assert.equal(await from('2001:dead::1'), 201, 'another /32');
  } finally {
    delete process.env.API_GUEST_LIMIT_ALL;
    await app.close();
    await start();
  }
});

test('the requests of a whole IPv6 /48 have a limit of their own', async () => {
  process.env.API_REQUEST_LIMIT = '2';
  await app.close();
  await start();
  try {
    const health = async (ip) => (await call('GET', '/health', { ip })).status;
    for (let net = 1; net <= 10; net++)
      for (let i = 1; i <= 2; i++) assert.equal(await health(`2001:db8:cccc:${net}::${i}`), 200);
    assert.equal(await health('2001:db8:cccc:99::1'), 429);
    assert.equal(await health('2001:db8:dddd:99::1'), 200);
  } finally {
    delete process.env.API_REQUEST_LIMIT;
    await app.close();
    await start();
  }
});
