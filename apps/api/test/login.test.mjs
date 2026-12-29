// Signing in with Google and Telegram, against a stand-in provider that signs like they do.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { exportJWK, exportSPKI, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { account } from '../../web/src/net/account.ts';
import { keptSession, accounts as tickets } from '../../web/src/net/ticket.ts';
import { createApp } from '../dist/app.js';
import { IdTokens, issuer } from '../dist/providers.js';

// the server as its own role, the test's own hands as the superuser
process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');

const mine = await generateKeyPair('RS256', { extractable: true });
const stranger = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(mine.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
let keysStatus = 200;
const provider = createServer((_, res) => res.writeHead(keysStatus).end(JSON.stringify({ keys: [jwk] })));
const issuers = () => {
  const keys = `http://127.0.0.1:${provider.address().port}/jwks`;
  return {
    google: issuer(['https://accounts.example', 'accounts.example'], 'our-site', keys),
    telegram: issuer(['https://oauth.example'], '4242', keys),
  };
};

let app;
let url;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
const start = async (with_ = issuers()) => {
  await app?.close();
  app = await createApp(with_);
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
};
before(async () => {
  await db.connect();
  await new Promise((ok) => provider.listen(0, '127.0.0.1', ok));
  await start();
});
after(async () => {
  await app.close();
  await db.end();
  provider.close();
});

let n = 0;
const VERIFIER = 'v'.repeat(43);
const NONCE = createHash('sha256').update(VERIFIER).digest('base64url');
const now = () => Math.floor(Date.now() / 1000);
/** A token as the provider would make it; `over` replaces claims, `key` and `header` forge it. */
const idToken = (sub, over = {}, key = mine.privateKey, header = { alg: 'RS256', kid: 'k1' }) =>
  new SignJWT({
    iss: 'https://accounts.example',
    aud: 'our-site',
    sub,
    iat: now(),
    exp: now() + 3600,
    jti: `${++n}`,
    nonce: NONCE,
    name: 'Real Name',
    email: 'someone@example.com',
    ...over,
  })
    .setProtectedHeader(header)
    .sign(key);
const telegram = (sub) => idToken(sub, { iss: 'https://oauth.example', aud: '4242' });

async function call(route, { body, token, method = 'POST' } = {}) {
  const r = await fetch(url + route, {
    method,
    headers: {
      'x-forwarded-for': `203.0.113.${++n % 250}`,
      ...(body && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const signIn = async (idTokenPromise, { provider: p = 'google', token } = {}) =>
  call(`/auth/login/${p}`, { body: { idToken: await idTokenPromise, verifier: VERIFIER }, token });
const guest = async () => (await call('/auth/guest')).body;
const accounts = async () => (await rows('select count(*)::int as n from iam.account'))[0].n;
const identities = (code) =>
  rows(
    `select i.provider, i.subject, i.is_primary from iam.identity i join iam.account a on a.id = i.account_id
     where a.public_code = $1 order by i.provider`,
    [code],
  );

test('signing in the first time makes an account, the next time finds it, and keeps only the number', async () => {
  const a = await signIn(idToken('g-1'));
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.account.state, 'active');
  assert.match(a.body.account.name, /^Öyinçi \d{4}$/);
  const b = await signIn(idToken('g-1', { iss: 'accounts.example' }));
  assert.deepEqual(b.body.account, a.body.account);
  assert.notEqual(b.body.token, a.body.token);
  assert.equal((await call('/me', { method: 'GET', token: b.body.token })).status, 200);
  assert.deepEqual(await identities(a.body.account.code), [{ provider: 'google', subject: 'g-1', is_primary: true }]);
  const [{ found }] =
    await rows(`select count(*)::int as found from iam.profile p join iam.identity i using (account_id)
    where p.display_name like '%Real%' or p.display_name like '%@%'`);
  assert.equal(found, 0);
});

test('a guest keeps the account, gets a new token and can add both providers', async () => {
  const g = await guest();
  const linked = await signIn(idToken('g-2'), { token: g.token });
  assert.equal(linked.status, 200);
  assert.deepEqual(linked.body.account, { ...g.account, state: 'active' });
  assert.equal((await call('/me', { method: 'GET', token: g.token })).status, 401, 'the guest token is replaced');
  const both = await signIn(telegram('t-2'), { provider: 'telegram', token: linked.body.token });
  assert.equal(both.status, 200);
  assert.equal(both.body.account.code, g.account.code);
  assert.equal((await signIn(telegram('t-2'), { provider: 'telegram' })).body.account.code, g.account.code);
  assert.equal((await signIn(idToken('g-2'))).body.account.code, g.account.code);
  const again = await signIn(idToken('g-2'), { token: both.body.token });
  assert.equal(again.status, 200, 'adding what is already there changes nothing');
  assert.equal((await identities(g.account.code)).length, 2);
});

test('a sign-in is never moved between accounts, and there is one per provider', async () => {
  const owner = await signIn(idToken('g-3'));
  const g = await guest();
  const taken = await signIn(idToken('g-3'), { token: g.token });
  assert.equal(taken.status, 409);
  assert.equal((await call('/me', { method: 'GET', token: g.token })).body.state, 'guest', 'nothing changed');
  assert.equal((await signIn(idToken('g-3b'), { token: owner.body.token })).status, 409);
  assert.equal((await identities(owner.body.account.code)).length, 1);

  const [x, y] = await Promise.all(['g-4', 'g-5'].map((s) => signIn(idToken(s), { token: g.token })));
  assert.deepEqual([x.status, y.status].sort(), [200, 401], 'two additions at once: the token is replaced once');
  assert.equal((await identities(g.account.code)).length, 1);
  const h = await guest();
  const two = await Promise.all([
    signIn(idToken('g-11'), { token: h.token }),
    signIn(telegram('t-11'), { provider: 'telegram', token: h.token }),
  ]);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 401], 'two providers at once');
  assert.equal((await identities(h.account.code)).length, 1);

  const before = await accounts();
  assert.equal((await signIn(idToken('g-6'), { token: `${g.token}x` })).status, 401);
  assert.equal(await accounts(), before, 'a dead session does not quietly make a new account');
});

test('an old session cannot add a way in to an account that already has one', async () => {
  const a = await signIn(idToken('g-12'));
  const age = (token) =>
    db.query("update iam.session set created_at = now() - interval '11 minutes' where id = $1", [token.split('.')[0]]);
  await age(a.body.token);
  const thief = await signIn(telegram('t-thief'), { provider: 'telegram', token: a.body.token });
  assert.equal(thief.status, 403);
  assert.equal(thief.body.message, 'sign in again first');
  assert.equal((await identities(a.body.account.code)).length, 1);
  assert.equal((await call('/me', { method: 'GET', token: a.body.token })).status, 200, 'the session goes on');
  assert.equal((await signIn(idToken('g-12'), { token: a.body.token })).status, 200, 'nothing is added');
  const fresh = await signIn(idToken('g-12'));
  const added = await signIn(telegram('t-12'), { provider: 'telegram', token: fresh.body.token });
  assert.equal(added.status, 200);

  const g = await guest();
  await age(g.token);
  assert.equal((await signIn(idToken('g-13'), { token: g.token })).status, 200, 'an old guest has no other way');
});

test('an account with a role takes no new sign-in, however fresh its token', async () => {
  const a = await signIn(idToken('g-role'));
  await rows(`insert into iam.account_role (account_id, role_id)
    select i.account_id, r.id from iam.identity i, iam.role r where i.subject = 'g-role' and r.code = 'moderator'`);
  const added = await signIn(telegram('t-role'), { provider: 'telegram', token: a.body.token });
  assert.equal(added.status, 403);
  assert.equal((await identities(a.body.account.code)).length, 1);
  assert.equal((await call('/me', { method: 'GET', token: a.body.token })).status, 200, 'the session is not spent');
});

test('two first sign-ins at once make one account', async () => {
  const before = await accounts();
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => signIn(idToken('g-7'))));
  assert.deepEqual(
    all.map((r) => r.status),
    [200, 200, 200, 200, 200],
  );
  assert.equal(new Set(all.map((r) => r.body.account.code)).size, 1);
  assert.equal(await accounts(), before + 1);
});

test('forged, foreign, old and repeated tokens are refused and make nothing', async () => {
  const used = await idToken('g-8');
  assert.equal((await signIn(used)).status, 200);
  const before = await accounts();
  const [head, body, signature] = (await idToken('g-9')).split('.');
  const none = Buffer.from('{"alg":"none"}').toString('base64url');
  const hmac = new TextEncoder().encode(await exportSPKI(mine.publicKey));
  // the last character of a 2048 bit signature has spare bits: another spelling of the same signature
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const respelled = used.slice(0, -1) + abc[abc.indexOf(used.at(-1)) ^ 1];
  const bytes = (t) => Buffer.from(t.split('.')[2], 'base64url').toString('hex');
  assert.ok(respelled !== used && bytes(respelled) === bytes(used));
  const bad = {
    replay: used,
    'replay with the signature respelled': respelled,
    'other site': await idToken('x', { aud: 'their-site' }),
    'other issuer': await idToken('x', { iss: 'https://evil.example' }),
    "telegram's token": await telegram('x'),
    expired: await idToken('x', { exp: now() - 60 }),
    'no expiry': await idToken('x', { exp: undefined }),
    'made before the API started': await idToken('x', { iat: now() - 120 }),
    'from the future': await idToken('x', { iat: now() + 600 }),
    'other key': await idToken('x', {}, stranger.privateKey),
    'unknown key id': await idToken('x', {}, mine.privateKey, { alg: 'RS256', kid: 'k2' }),
    'public key as a secret': await idToken('x', {}, hmac, { alg: 'HS256', kid: 'k1' }),
    unsigned: `${none}.${body}.`,
    'changed claims': `${head}.${Buffer.from('{"sub":"admin"}').toString('base64url')}.${signature}`,
    'no nonce': await idToken('x', { nonce: undefined }),
    "another client's nonce": await idToken('x', { nonce: 'n'.repeat(43) }),
    'no subject': await idToken(undefined),
    'empty subject': await idToken(''),
    'number subject': await idToken(7),
    'huge subject': await idToken('s'.repeat(256)),
    garbage: 'not.a.token',
  };
  for (const [what, token] of Object.entries(bad)) assert.equal((await signIn(token)).status, 401, what);
  const stolen = await idToken('x');
  const wrong = await call('/auth/login/google', { body: { idToken: stolen, verifier: 'w'.repeat(43) } });
  assert.equal(wrong.status, 401, 'the token alone is not enough');
  const v = VERIFIER;
  for (const body of [
    undefined,
    {},
    { idToken: 'x' },
    { idToken: 5, verifier: v },
    { idToken: 'x'.repeat(8193), verifier: v },
    { idToken: 'x', verifier: 'short' },
    { idToken: 'x', verifier: v, admin: true },
  ])
    assert.equal((await call('/auth/login/google', { body })).status, 400, JSON.stringify(body)?.slice(0, 40));
  for (const p of ['oneid', 'toString', '__proto__'])
    assert.equal((await signIn(idToken('x'), { provider: p })).status, 404, p);
  assert.equal(await accounts(), before);
});

test('a token too old for a sign-in is refused', async () => {
  let time = now();
  const tokens = new IdTokens(issuers(), () => time);
  const use = (token) => tokens.subject('google', token, VERIFIER);
  time += 1000;
  await assert.rejects(use(await idToken('x', { iat: time - 320 })), { status: 401 });
  assert.deepEqual(await use(await idToken('x', { iat: time - 200 })), { provider: 'google', subject: 'x' });

  const iat = time;
  const last = await idToken('y', { iat });
  await use(last);
  time = iat + 310.5; // the last moment the age check lets it through
  await use(await idToken('z', { iat: Math.floor(time) })); // another sign-in clears out what has run out
  await assert.rejects(use(last), { status: 401 });
});

test('a closed account does not sign in', async () => {
  const a = await signIn(idToken('g-10'));
  await db.query("update iam.account set state = 'suspended' where public_code = $1", [a.body.account.code]);
  assert.equal((await signIn(idToken('g-10'))).status, 403);
});

test('without a client id a provider is off; when its keys cannot be had it says so', async () => {
  await start({});
  const off = await signIn(idToken('x'));
  assert.equal(off.status, 503);
  assert.match(off.body.message, /off: no client id/);
  assert.equal((await call('/auth/guest')).status, 201, 'guests go on');

  keysStatus = 500;
  await start();
  const down = await signIn(idToken('x'));
  assert.equal(down.status, 503);
  assert.equal(down.body.message, 'google cannot be reached');
  keysStatus = 200;
});

test("the menus' account service: sign in keeps the guest, sign out, the other account, age", async () => {
  const saved = new Map();
  const kept = keptSession(() => ({
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
    removeItem: (k) => saved.delete(k),
  }));
  let given;
  let answer;
  const libraries = {
    google: { initialize: (o) => (given = o), renderButton() {} },
    telegram: {
      auth(o, f) {
        given = o;
        void answer().then(f);
      },
    },
  };
  let changes = 0;
  let forgotten = 0;
  let taken = 0;
  const locks = {
    request(_, f) {
      taken++;
      return f();
    },
  };
  const menu = account({
    api: url,
    kept,
    ids: { google: 'our-site', telegram: '4242' },
    changed: () => changes++,
    forget: () => forgotten++,
    load: async (p) => libraries[p],
    locks,
  });
  assert.deepEqual(menu.providers, ['google', 'telegram']);
  assert.equal(await menu.me(), undefined);
  await tickets(url, kept, fetch, locks)(); // the first visit makes a guest
  const guest = await menu.me();
  assert.equal(guest.state, 'guest');

  const google = async (sub) => {
    let done;
    const result = new Promise((ok) => (done = ok));
    await menu.google({}, done);
    given.callback({ credential: await idToken(sub, { nonce: given.nonce }) });
    return result;
  };
  const before = kept.get();
  const signed = await google('menu-player');
  assert.ok(signed.ok, JSON.stringify(signed));
  assert.deepEqual([signed.me.code, signed.me.state], [guest.code, 'active']);
  assert.notEqual(kept.get(), before);
  assert.deepEqual(
    [kept.signed(), changes, forgotten],
    [true, 1, 0],
    'added to the same account: nothing is forgotten',
  );

  const press = await menu.telegram((r) => (answer.result = r));
  answer = async () => ({
    id_token: await idToken('menu-telegram', { iss: 'https://oauth.example', aud: '4242', nonce: given.nonce }),
  });
  let done;
  const linked = new Promise((ok) => (done = ok));
  (await menu.telegram(done))();
  assert.ok((await linked).ok);
  answer = async () => ({ error: 'popup_closed' });
  const closed = new Promise((ok) => (done = ok));
  (await menu.telegram(done))();
  assert.deepEqual(await closed, { ok: false, why: 'failed' });
  assert.equal(typeof press, 'function');

  assert.deepEqual(await menu.declareAge('2000-02-30'), { ok: false, why: 'invalid' });
  const aged = await menu.declareAge('2000-02-01');
  assert.deepEqual([aged.ok, aged.me.age, aged.me.declared], [true, 'adult', true]);
  const sofar = changes;
  assert.deepEqual(await menu.declareAge('2015-01-01'), { ok: false, why: 'age-given' });
  assert.equal(changes, sofar + 1, 'the line starts again with the age that is kept');

  // an export holds no lock: the game may have to fetch a ticket while it is under way
  await menu.me();
  const held = taken;
  assert.equal((await menu.request('GET', '/me/export')).status, 200);
  assert.equal(taken, held);

  const own = kept.get();
  const before_out = forgotten;
  assert.equal(await menu.logout(), 'out');
  assert.equal(forgotten, before_out + 1, 'signing out forgets too');
  assert.deepEqual([kept.get(), kept.signed(), await menu.me()], [undefined, false, undefined]);
  assert.equal((await call('/me', { method: 'GET', token: own })).status, 401, 'the session is ended for all');

  await tickets(url, kept, fetch, locks)();
  assert.notEqual((await menu.me()).code, guest.code);
  assert.deepEqual(await google('menu-player'), { ok: false, why: 'other-account' });
  assert.equal(kept.signed(), false, 'a refusal leaves a guest a guest');
  // another sign-in is not taken for the refused one: it is added to this guest
  const second = kept.get();
  const added = await google('menu-second');
  assert.equal(added.me.code, (await menu.me()).code);
  assert.notEqual(added.me.code, guest.code);
  assert.equal((await call('/me', { method: 'GET', token: second })).status, 401);
  await menu.logout();
  await tickets(url, kept, fetch, locks)();
  // what one session was told is not held against the next one: it is warned first
  assert.deepEqual(await google('menu-player'), { ok: false, why: 'other-account' });
  await menu.logout();
  await tickets(url, kept, fetch, locks)();
  // the game makes a guest right after a sign-out, so signing out first never gets there: pressing again does
  assert.deepEqual(await google('menu-player'), { ok: false, why: 'other-account' });
  const left = kept.get();
  const before_over = forgotten;
  assert.equal((await google('menu-player')).me.code, guest.code);
  assert.equal(forgotten, before_over + 1, 'another account than a moment ago: forgotten');
  assert.equal((await call('/me', { method: 'GET', token: left })).status, 401, 'the session left is ended');
  await menu.logout();
  const back = await google('menu-player');
  assert.equal(back.me.code, guest.code, 'the account is where it was left');
  // an ended session does not stand in the way of signing in
  await call('/auth/logout', { token: kept.get() });
  assert.equal((await google('menu-player')).me.code, guest.code);

  // a session ended elsewhere: asking who one is tells the game line
  await call('/auth/logout', { token: kept.get() });
  const seen = changes;
  assert.equal(await menu.me(), undefined);
  assert.equal(changes, seen + 1);
  await google('menu-player');

  // signing in again calls off a removal, and says so
  await menu.me();
  const removed = await menu.request('POST', '/me/delete', { confirm: guest.code });
  assert.equal(removed.status, 200);
  await menu.logout();
  const again = await google('menu-player');
  assert.deepEqual([again.restored, again.me.code], [true, guest.code]);

  // a warning is forgotten when the menu asks again: it is not consent hours later
  await menu.logout();
  await tickets(url, kept, fetch, locks)();
  assert.deepEqual(await google('menu-player'), { ok: false, why: 'other-account' });
  await menu.me();
  assert.deepEqual(await google('menu-player'), { ok: false, why: 'other-account' });
  assert.equal((await google('menu-player')).me.code, guest.code);

  // another window changes the account: what this menu still shows is not acted on
  await menu.me();
  kept.drop(kept.get());
  kept.mark(false);
  await tickets(url, kept, fetch, locks)();
  assert.deepEqual(await menu.declareAge('1990-01-01'), { ok: false, why: 'switched' });
  await menu.me();
  kept.drop(kept.get());
  await tickets(url, kept, fetch, locks)();
  assert.equal(await menu.request('GET', '/me/consents'), 'switched', 'nor is anything else asked about it');
  assert.equal(await menu.request('GET', '/me/consents'), 'switched', 'not on the second try either');
  await menu.me();
  assert.deepEqual(await menu.request('GET', '/me/consents'), { status: 200, data: [] });
  const refused = await menu.request('POST', '/reports', {});
  assert.equal(refused.status, 400);
  assert.equal((await menu.request('DELETE', '/blocks/NOSUCHCODE')).status < 500, true);
  await menu.logout();
  assert.deepEqual(await menu.request('GET', '/me/consents'), { status: 401, data: undefined });
  await tickets(url, kept, fetch, locks)();
  assert.equal((await menu.me()).declared, false, 'the other account is untouched');

  // the answer to a sign-in is lost after the service acted: no new guest takes the account's place
  const losing = account({
    api: url,
    kept,
    ids: { google: 'our-site' },
    changed() {},
    load: async (p) => libraries[p],
    locks,
    ask: async (u, init) => {
      const r = await fetch(u, init);
      if (u.endsWith('/auth/login/google')) throw new Error('the line dropped');
      if (u.endsWith('/auth/logout')) throw new Error('the line dropped');
      return r;
    },
  });
  let heard;
  const lost = new Promise((ok) => (heard = ok));
  await losing.google({}, heard);
  given.callback({ credential: await idToken('lost-player', { nonce: given.nonce }) });
  assert.deepEqual(await lost, { ok: false, why: 'failed' });
  await tickets(url, kept, fetch, locks)();
  assert.equal(kept.get(), undefined, 'the ended guest session is not replaced');
  const found = await google('lost-player');
  assert.equal(found.me.state, 'active');
  assert.equal(await losing.logout(), 'unreached');
  assert.equal(kept.get(), undefined);

  // the account changes while an export is under way: whoever is here now does not get it
  await menu.logout();
  await tickets(url, kept, fetch, locks)();
  const slow = account({
    api: url,
    kept,
    ids: {},
    changed() {},
    locks,
    ask: async (u, init) => {
      const r = await fetch(u, init);
      if (u.endsWith('/me/export')) kept.set('somebody-else');
      return r;
    },
  });
  await slow.me();
  assert.equal(await slow.request('GET', '/me/export'), 'switched');
  kept.drop('somebody-else');

  const off = account({ api: url, kept, ids: {}, changed() {}, locks });
  assert.deepEqual(off.providers, []);
  await assert.rejects(
    off.google({}, () => {}),
    /no client id/,
  );
});

test('the kept session: another window signing out is believed, a refused write is not', () => {
  const box = new Map();
  let full = false;
  const kept = keptSession(() => ({
    getItem: (k) => box.get(k) ?? null,
    setItem(k, v) {
      if (full) throw new Error('quota');
      box.set(k, v);
    },
    removeItem: (k) => box.delete(k),
  }));
  kept.set('one');
  box.delete('uz3d.session');
  assert.equal(kept.get(), undefined);
  kept.set('two');
  full = true;
  kept.set('three');
  assert.equal(kept.get(), 'three', 'not the older one in storage');
});
