// Taking one's data, removing oneself, the ways in, and what is thrown away with time: against the real database and a
// stand-in provider that signs like Google does.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { openSaves } from '../../game/src/save/saves.ts';
import { createApp } from '../dist/app.js';
import { Privacy } from '../dist/privacy.js';
import { issuer } from '../dist/providers.js';

// the server as its own role, the test's own hands as the superuser
process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');

const keys = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const provider = createServer((_, res) => res.end(JSON.stringify({ keys: [jwk] })));
const VERIFIER = 'v'.repeat(43);
const nonce = createHash('sha256').update(VERIFIER).digest('base64url');

let app;
let url;
let privacy;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
const one = async (sql, values) => (await rows(sql, values))[0];
before(async () => {
  await db.connect();
  await new Promise((ok) => provider.listen(0, '127.0.0.1', ok));
  const jwks = `http://127.0.0.1:${provider.address().port}/jwks`;
  app = await createApp({
    google: issuer(['https://accounts.example'], 'our-site', jwks),
    telegram: issuer(['https://oauth.example'], '4242', jwks),
  });
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  privacy = app.get(Privacy);
});
after(async () => {
  await app.close();
  await db.end();
  provider.close();
});

let n = 0;
async function call(route, token, body, method = body === undefined ? 'GET' : 'POST') {
  const r = await fetch(url + route, {
    method,
    headers: {
      'x-forwarded-for': `192.0.2.${++n % 250}`,
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const post = (route, token, body = {}) => call(route, token, body);
const del = (route, token) => call(route, token, undefined, 'DELETE');
const idOf = async (code) => (await one('select id from iam.account where public_code = $1', [code])).id;
async function guest() {
  const { body } = await call('/auth/guest', undefined, undefined, 'POST');
  return { token: body.token, code: body.account.code, id: await idOf(body.account.code) };
}
async function signIn(sub, token, who = 'google') {
  const [iss, aud] = who === 'google' ? ['https://accounts.example', 'our-site'] : ['https://oauth.example', '4242'];
  const now = Math.floor(Date.now() / 1000);
  const idToken = await new SignJWT({ iss, aud, sub, iat: now, exp: now + 3600, jti: randomUUID(), nonce })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .sign(keys.privateKey);
  return post(`/auth/login/${who}`, token, { idToken, verifier: VERIFIER });
}
async function player(sub = randomUUID()) {
  const { status, body } = await signIn(sub);
  assert.equal(status, 200);
  return { sub, token: body.token, code: body.account.code, id: await idOf(body.account.code) };
}
const playerId = async (account) => (await one('select id from game.player where account_id = $1', [account])).id;
async function earns(account) {
  await db.query(`insert into game.coin (code, name) values ('som', '{"uz":"som"}') on conflict (code) do nothing`);
  const p = await playerId(account);
  const w = await one(
    `insert into game.wallet (player_id, coin_id) select $1, id from game.coin where code = 'som' returning id`,
    [p],
  );
  await db.query(
    `insert into game.wallet_entry (wallet_id, delta, balance_after, reason, idempotency_key)
     values ($1, 500, 0, 'reward', $2)`,
    [w.id, randomUUID()],
  );
  await db.query(`insert into game.player_place (player_id, code, found_at) values ($1, 'chorsu', now())`, [p]);
}
const age = (account, interval) =>
  db.query(`update iam.session set created_at = now() - $2::interval where account_id = $1`, [account, interval]);
const due = (account) =>
  db.query(`update iam.data_request set due_at = now() - interval '1 second' where account_id = $1`, [account]);

test('the export holds what is the player’s and nothing else about others', async () => {
  const [a, b] = [await player(), await guest()];
  await earns(a.id);
  await db.query(
    `with i as (insert into game.item (code, name, kind) values ('paint:anor', '{"uz":"anor"}', 'paint') returning id)
     insert into game.inventory (player_id, item_id, origin) select $1, i.id, 'bought_coin' from i`,
    [await playerId(a.id)],
  );
  await post('/reports', a.token, { player: b.code, subject: 'behaviour', category: 'spam', body: 'my words' });
  await post(`/blocks/${b.code}`, a.token);
  const friend = await player();
  await db.query(
    `insert into social.friendship (requester_id, addressee_id, state, accepted_at) values ($1, $2, 'accepted', now())`,
    [friend.id, a.id],
  );
  await post('/reports', b.token, { player: a.code, subject: 'behaviour', category: 'insult', body: 'about them' });

  assert.equal((await call('/me/export')).status, 401);
  const { status, body } = await call('/me/export', a.token);
  assert.equal(status, 200);
  assert.equal(body.account.code, a.code);
  assert.deepEqual([body.money[0].delta, body.money[0].balance, body.places[0].code], ['500', '500', 'chorsu']);
  assert.deepEqual([body.reports.map((r) => r.about), body.blocks.map((r) => r.code)], [[b.code], [b.code]]);
  assert.equal(body.identities[0].subject, a.sub);
  assert.deepEqual(
    body.items.map((i) => i.code),
    ['paint:anor'],
  );
  assert.deepEqual(body.openings, []);
  // a box of theirs, with what was paid for it
  const paid = await one(
    `insert into game.wallet_entry (wallet_id, delta, balance_after, reason, idempotency_key)
     select id, -150, 0, 'loot_box', $2 from game.wallet where player_id = $1 returning id`,
    [await playerId(a.id), randomUUID()],
  );
  const box = await one(`insert into game.loot_box (code, name) values ('export_box', '{"uz":"x"}') returning id`);
  const version = await one(
    `insert into game.loot_box_version (loot_box_id, version, table_hash) values ($1, 1, 'tttt') returning id`,
    [box.id],
  );
  const drop = await one(
    `insert into game.loot_drop (box_version_id, item_id, weight, probability)
     select $1, id, 1, 1 from game.item where code = 'paint:anor' returning id`,
    [version.id],
  );
  await db.query('update game.loot_box_version set published_at = now() where id = $1', [version.id]);
  await db.query(
    `insert into game.loot_opening (player_id, box_version_id, drop_id, roll, pool, wallet_entry_id)
     values ($1, $2, $3, 0.5, '{anor}', $4)`,
    [await playerId(a.id), version.id, drop.id, paid.id],
  );
  // as the game server of before writes it during a deploy: without the payment, at its moment
  await db.query(
    `insert into game.wallet_entry (wallet_id, delta, balance_after, reason, idempotency_key, created_at)
     select id, -70, 0, 'loot_box', $2, '2026-01-02' from game.wallet where player_id = $1`,
    [await playerId(a.id), randomUUID()],
  );
  await db.query(
    `insert into game.loot_opening (player_id, box_version_id, drop_id, roll, pool, created_at)
     values ($1, $2, $3, 0.5, '{anor}', '2026-01-02')`,
    [await playerId(a.id), version.id, drop.id],
  );
  // one export for both: an account has three an hour
  const { openings } = (await call('/me/export', a.token)).body;
  assert.deepEqual(
    openings.map((o) => [o.code, o.price, o.table]),
    [
      ['paint:anor', '150', 'tttt'],
      ['paint:anor', '70', 'tttt'],
    ],
  );
  assert.deepEqual(
    body.friends.map((f) => f.code),
    [friend.code],
  );
  const all = JSON.stringify(body);
  assert.ok(!all.includes('about them') && !all.includes(b.id), 'what others say and who they are stays theirs');
  assert.ok(!all.includes('refresh_hash'));
  assert.equal((await one('select kind from iam.data_request where account_id = $1', [a.id])).kind, 'export');

  await age(a.id, '11 minutes');
  assert.equal((await call('/me/export', a.token)).body.message, 'sign in again first');
  await age(b.id, '1 day');
  assert.equal((await call('/me/export', b.token)).status, 200, 'a guest cannot sign in again');
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await call('/me/export', b.token)).status);
  assert.deepEqual(statuses.slice(-2), [429, 429]);
});

test('ways in: listed, taken off except the last, and every session can be ended', async () => {
  const a = await player();
  assert.equal((await del('/me/identities/google', a.token)).status, 409);
  const linked = (await signIn(randomUUID(), a.token, 'telegram')).body.token;
  assert.deepEqual(
    (await call('/me/identities', linked)).body.map((i) => i.provider),
    ['google', 'telegram'],
  );
  assert.equal((await del('/me/identities/apple', linked)).status, 404);
  const elsewhere = (await signIn(a.sub)).body.token;
  await age(a.id, '11 minutes');
  assert.equal((await del('/me/identities/telegram', linked)).status, 403);
  await age(a.id, '1 minute');
  assert.equal((await del('/me/identities/telegram', linked)).status, 204);
  assert.equal((await call('/me', linked)).status, 200);
  assert.equal((await call('/me', elsewhere)).status, 401, 'the others are ended');

  const second = (await signIn(a.sub)).body.token;
  assert.equal((await post('/auth/logout-all', second)).status, 204);
  for (const t of [linked, second]) assert.equal((await call('/me', t)).status, 401);
});

test('removal: asked twice over, called off by signing in, then done for good', async () => {
  const [a, friend] = [await player(), await guest()];
  await earns(a.id);
  await db.query(`update iam.account set birth_date = '2000-01-01' where id = $1`, [a.id]);
  await post(`/blocks/${friend.code}`, a.token);
  await post(`/blocks/${a.code}`, friend.token);

  assert.equal((await post('/me/delete', a.token, { confirm: friend.code })).status, 400);
  await age(a.id, '11 minutes');
  assert.equal((await post('/me/delete', a.token, { confirm: a.code })).status, 403);
  await age(a.id, '1 minute');
  const asked = await post('/me/delete', a.token, { confirm: a.code });
  assert.equal(asked.status, 200);
  assert.ok(new Date(asked.body.due) - Date.now() > 13 * 86_400_000);
  assert.equal((await call('/me', a.token)).status, 401);
  await privacy.sweep();
  assert.equal((await one('select state from iam.account where id = $1', [a.id])).state, 'deletion_requested');

  const back = await signIn(a.sub);
  assert.deepEqual([back.body.restored, back.body.account.state, back.body.account.code], [true, 'active', a.code]);
  assert.equal((await one(`select state from iam.data_request where account_id = $1`, [a.id])).state, 'rejected');

  await post('/me/delete', back.body.token, { confirm: a.code });
  await due(a.id);
  await Promise.all([privacy.sweep(), privacy.sweep()]);
  const gone = await one(
    `select a.state, a.birth_date, a.public_code, p.display_name,
       (select count(*)::int from iam.identity where account_id = a.id) ids,
       (select count(*)::int from iam.session where account_id = a.id) sessions,
       (select count(*)::int from iam.block where a.id in (account_id, blocked_id)) blocks,
       (select count(*)::int from game.player_place l join game.player g on g.id = l.player_id where g.account_id = a.id) places,
       (select count(*)::int from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
          join game.player g on g.id = w.player_id where g.account_id = a.id) money
     from iam.account a join iam.profile p on p.account_id = a.id where a.id = $1`,
    [a.id],
  );
  assert.deepEqual(
    [gone.state, gone.birth_date, gone.display_name, gone.ids, gone.sessions, gone.blocks, gone.places, gone.money],
    ['deleted', null, 'Öçirilgan', 0, 0, 0, 0, 1],
  );
  assert.notEqual(gone.public_code, a.code);
  const fresh = await signIn(a.sub);
  assert.deepEqual([fresh.status, fresh.body.restored, fresh.body.account.code === a.code], [200, undefined, false]);
});

test('a ban outlives the removal, and a guest is removed after an hour', async () => {
  const [bad, g] = [await player(), await guest()];
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'permanent_ban', '{"uz":"x"}', tstzrange(now(), null))`,
    [bad.id],
  );
  assert.equal((await post('/me/delete', bad.token, { confirm: bad.code })).status, 200);
  const asked = await post('/me/delete', g.token, { confirm: g.code });
  assert.ok(new Date(asked.body.due) - Date.now() < 3_700_000);
  await due(bad.id);
  await due(g.id);
  await privacy.sweep();
  assert.equal((await one('select state from iam.account where id = $1', [g.id])).state, 'deleted');
  assert.equal((await signIn(bad.sub)).status, 403, 'no new account for a banned sign-in');
});

test('a sanctioned guest is removed all the same, and what stays of them ends', async () => {
  const g = await guest();
  assert.equal((await post('/me/age', g.token, { birthDate: '2000-01-01' })).status, 200);
  const [{ id: terms }] = await rows(
    `insert into iam.consent_document (kind, version, body, published_at) values ('terms', $1, '{"uz":"x"}', now())
     returning id`,
    [randomUUID()],
  );
  assert.equal((await post(`/me/consents/${terms}`, g.token)).status, 204);
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'permanent_ban', '{"uz":"x"}', tstzrange(now(), null))`,
    [g.id],
  );
  assert.equal((await post('/me/delete', g.token, { confirm: g.code })).status, 200);
  await due(g.id);
  await privacy.sweep();
  const gone = await one(
    `select a.state, a.birth_date, p.display_name, extract(day from upper(s.active) - now())::int as days
     from iam.account a join iam.profile p on p.account_id = a.id join social.sanction s on s.account_id = a.id
     where a.id = $1`,
    [g.id],
  );
  assert.deepEqual([gone.state, gone.birth_date, gone.display_name], ['deleted', null, 'Öçirilgan']);
  assert.equal((await rows('select 1 from iam.consent where account_id = $1', [g.id])).length, 0);
  assert.ok(gone.days > 360 && gone.days <= 365, `ends in ${gone.days} days`);
  await db.query(
    `update social.sanction set active = tstzrange(now() - interval '2 days', now() - interval '1 day') where account_id = $1`,
    [g.id],
  );
  await privacy.sweep();
  assert.equal((await rows('select 1 from social.sanction where account_id = $1', [g.id])).length, 0);
});

test('an idle guest is kept only while a case is open or a sanction runs', async () => {
  const [by, open, muted, served] = [await guest(), await guest(), await guest(), await guest()];
  // neither a warning, which never ends, nor a copy taken of the data keeps anybody
  const [warned, copied] = [await guest(), await guest()];
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'warning', '{"uz":"x"}', tstzrange(now(), null))`,
    [warned.id],
  );
  assert.equal((await call('/me/export', copied.token)).status, 200);
  await post('/reports', by.token, { player: open.code, subject: 'name', category: 'other' });
  for (const [g, from, to] of [
    [muted, '1 day', `now() + interval '1 day'`],
    [served, '3 days', `now() - interval '1 day'`],
  ])
    await db.query(
      `insert into social.sanction (account_id, kind, reason, active)
       values ($1, 'text_mute', '{"uz":"x"}', tstzrange(now() - interval '${from}', ${to}))`,
      [g.id],
    );
  await db.query(
    `update iam.account set created_at = now() - interval '31 days', last_seen_at = null where id = any($1)`,
    [[open.id, muted.id, served.id, warned.id, copied.id]],
  );
  await privacy.sweep();
  const state = async (g) => (await one('select state from iam.account where id = $1', [g.id])).state;
  assert.deepEqual([await state(open), await state(muted), await state(served)], ['guest', 'guest', 'deleted']);
  assert.equal(await state(warned), 'deleted');
  assert.equal((await rows('select 1 from iam.account where id = $1', [copied.id])).length, 0);
});

test('time throws away idle guests, ended sessions and old words, and leaves the rest', async () => {
  const [idle, played, recent, reported] = [await guest(), await guest(), await guest(), await guest()];
  await earns(played.id);
  const words = { player: reported.code, subject: 'name', category: 'other', body: 'old words' };
  await post('/reports', recent.token, words);
  // the same about another thing joins nothing: no moderator sees it, and it goes after a month
  await post('/reports', recent.token, { ...words, subject: 'avatar' });
  await db.query(`update social.report set created_at = now() - interval '31 days' where target_account_id = $1`, [
    reported.id,
  ]);
  // what is that old is not listed to its author either, joined or not
  assert.deepEqual((await call('/me/export', recent.token)).body.reports, []);
  for (const g of [idle, played, reported])
    await db.query(
      `update iam.account set created_at = now() - interval '31 days', last_seen_at = null where id = $1`,
      [g.id],
    );
  await db.query(`update social.moderation_case set state = 'closed' where target_account_id = $1`, [reported.id]);
  // the trigger keeps updated_at current: switched off to make the case look old
  await db.query('alter table social.moderation_case disable trigger user');
  await db.query(
    `update social.moderation_case set updated_at = now() - interval '2 years' where target_account_id = $1`,
    [reported.id],
  );
  await db.query('alter table social.moderation_case enable trigger user');
  await db.query(`update iam.session set expires_at = now() - interval '31 days' where account_id = $1`, [recent.id]);
  await privacy.sweep();
  const left = await rows('select id from iam.account where id = any($1)', [
    [idle.id, played.id, recent.id, reported.id],
  ]);
  assert.deepEqual(left.map((r) => r.id).sort(), [played.id, recent.id, reported.id].sort());
  assert.equal((await rows('select 1 from iam.session where account_id = $1', [recent.id])).length, 0);
  assert.deepEqual(await rows('select body, subject from social.report where target_account_id = $1', [reported.id]), [
    { body: null, subject: 'name' },
  ]);
  // a closed case keeps the row for the record, without the person
  assert.equal((await one('select state from iam.account where id = $1', [reported.id])).state, 'deleted');
});

test('consent: the newest published text, given and taken back', async () => {
  const a = await player();
  const doc = async (kind, published = `now()`) =>
    (
      await one(
        `insert into iam.consent_document (kind, version, body, published_at)
         values ($1, $2, '{"uz":"matn"}', ${published}) returning id`,
        [kind, randomUUID()],
      )
    ).id;
  await doc('terms', `now() - interval '1 day'`);
  const terms = await doc('terms');
  const minor = await doc('minor');
  const draft = await doc('privacy', 'null');
  const list = async () => (await call('/me/consents', a.token)).body;
  assert.deepEqual((await list()).map((d) => d.kind).sort(), ['minor', 'terms']);
  assert.equal((await list()).find((d) => d.kind === 'terms').id, terms);
  assert.equal((await post(`/me/consents/${draft}`, a.token)).status, 404);
  assert.equal((await post(`/me/consents/${minor}`, a.token)).status, 403);
  assert.equal((await post(`/me/consents/${terms}`, a.token)).status, 204);
  assert.ok((await list()).find((d) => d.id === terms).grantedAt);
  assert.equal((await del(`/me/consents/${terms}`, a.token)).status, 204);
  assert.ok((await list()).find((d) => d.id === terms).withdrawnAt);
  assert.equal((await post(`/me/consents/${terms}`, a.token)).status, 204);
  assert.equal((await list()).find((d) => d.id === terms).withdrawnAt, null);
});

test('a sanctioned player cannot take a sign-in off, or out by being removed', async () => {
  const a = await player();
  const linked = (await signIn(randomUUID(), a.token, 'telegram')).body.token;
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'text_mute', '{"uz":"x"}', tstzrange(now(), null))`,
    [a.id],
  );
  assert.equal((await del('/me/identities/google', linked)).body.message, 'not while a sanction holds');
  assert.equal((await post('/me/delete', linked, { confirm: a.code })).status, 200);
  await due(a.id);
  await privacy.sweep();
  assert.equal((await rows('select 1 from iam.identity where account_id = $1', [a.id])).length, 2);
  assert.equal((await signIn(a.sub)).status, 403);
  await db.query('update social.sanction set revoked_at = now() where account_id = $1', [a.id]);
  await privacy.sweep();
  assert.equal((await rows('select 1 from iam.identity where account_id = $1', [a.id])).length, 0);
});

test('one removal that fails does not stop the rest; an idle guest who gave a birth date goes too', async () => {
  const [stuck, next, aged] = [await player(), await player(), await guest()];
  for (const p of [stuck, next]) {
    await post('/me/delete', p.token, { confirm: p.code });
    await due(p.id);
  }
  // an erasure of this one fails: its player row is missing
  await db.query('delete from game.player where account_id = $1', [stuck.id]);
  assert.equal((await post('/me/age', aged.token, { birthDate: '1990-01-01' })).status, 200);
  await db.query(`update iam.account set created_at = now() - interval '31 days', last_seen_at = null where id = $1`, [
    aged.id,
  ]);
  await privacy.sweep();
  const state = async (id) => (await one('select state from iam.account where id = $1', [id]))?.state;
  assert.deepEqual(
    [await state(stuck.id), await state(next.id), await state(aged.id)],
    ['deletion_requested', 'deleted', undefined],
  );
  await db.query(`update iam.data_request set state = 'rejected' where account_id = $1`, [stuck.id]);
});

test('what the game still holds about a removed account is not written back', async () => {
  const [a, friend] = [await player(), await player()];
  const friendships = () => rows('select 1 from social.friendship where $1 in (requester_id, addressee_id)', [a.id]);
  await db.query(`insert into social.friendship (requester_id, addressee_id, state) values ($1, $2, 'accepted')`, [
    a.id,
    friend.id,
  ]);
  await post('/me/delete', a.token, { confirm: a.code });
  await due(a.id);
  await privacy.sweep();
  assert.equal((await friendships()).length, 0, 'gone with the account');
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'uz3d-')), 'journal.jsonl');
  const saves = await openSaves(process.env.TEST_GAME_DATABASE_URL, file);
  const p = await playerId(a.id);
  saves.keep(a.id, [1, 0, 1, 0]);
  saves.store({ player: friend.id, rows: [], friend: a.id });
  saves.store({
    player: a.id,
    rows: [],
    deed: { building: 'b-removed', price: 1, boughtAt: Date.now(), collectedAt: Date.now() },
  });
  await saves.close();
  assert.equal((await rows('select 1 from game.deed where player_id = $1', [p])).length, 0);
  assert.equal((await one('select last_position from game.player where id = $1', [p])).last_position, null);
  assert.equal((await friendships()).length, 0);
});

test('the day’s tasks are in the export, go with the account, and are thrown away after 60 days', async () => {
  const a = await player();
  const p = await playerId(a.id);
  const put = (ago, mahalla) =>
    db.query(
      `insert into game.daily_task (player_id, day, slot, code, mahalla, done, paid)
       values ($1, (now() at time zone 'Asia/Tashkent')::date - $2::int, 2, 'mahalla-jobs', $3, 1, true)`,
      [p, ago, mahalla],
    );
  const closed = (ago) =>
    db.query(
      `insert into game.daily_closed (day, mahalla) values ((now() at time zone 'Asia/Tashkent')::date - $1::int, '1:1')`,
      [ago],
    );
  await put(0, '1:1');
  await put(59, '1:1');
  await put(61, '1:1');
  // somebody else's rows are not theirs; a guest who is nothing but a task goes, task and all
  const idle = await guest();
  const theirs = await playerId(idle.id);
  await db.query(
    `insert into game.daily_task (player_id, day, slot, code, mahalla, done)
     values ($1, (now() at time zone 'Asia/Tashkent')::date - 1, 0, 'ride', '2:2', 1)`,
    [theirs],
  );
  await closed(59);
  await closed(61);
  await privacy.sweep();
  const { dailyTasks } = (await call('/me/export', a.token)).body;
  assert.equal(dailyTasks.length, 2);
  assert.deepEqual(
    { ...dailyTasks[1], day: undefined },
    { day: undefined, slot: 2, code: 'mahalla-jobs', mahalla: '1:1', done: 1, paid: true },
  );
  assert.equal((await rows('select 1 from game.daily_closed where mahalla = $1', ['1:1'])).length, 1);
  await db.query(`update iam.account set created_at = now() - interval '31 days', last_seen_at = null where id = $1`, [
    idle.id,
  ]);
  await privacy.sweep();
  assert.equal((await rows('select 1 from iam.account where id = $1', [idle.id])).length, 0);
  assert.equal((await rows('select 1 from game.daily_task where player_id = $1', [theirs])).length, 0);

  assert.equal((await post('/me/delete', a.token, { confirm: a.code })).status, 200);
  await due(a.id);
  await privacy.sweep();
  assert.equal((await rows('select 1 from game.daily_task where player_id = $1', [p])).length, 0);
});
