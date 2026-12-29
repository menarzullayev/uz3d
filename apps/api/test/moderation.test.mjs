// Reports, blocks, sanctions, appeals and the moderator's side, against the real database.
import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { signingKey } from '@uz3d/game/ticket';
import pg from 'pg';
import { ticketIdentify } from '../../game/src/identify.ts';
import { moderationFeature } from '../../game/src/moderation/index.ts';
import { startServer } from '../../game/src/server.ts';
import { connect, until } from '../../game/test/client.ts';
import { createApp } from '../dist/app.js';
import { guestCodes, SEALED } from '../dist/guest-code.js';
import { Privacy } from '../dist/privacy.js';

// the server as its own role, the test's own hands as the superuser
process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL;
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

let n = 0;
async function call(route, token, body, method = body === undefined ? 'GET' : 'POST') {
  const r = await fetch(url + route, {
    method,
    headers: {
      'x-forwarded-for': `198.51.100.${++n % 250}`,
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
const post = (route, token, body = {}) => call(route, token, body);
async function guest() {
  const { body } = await call('/auth/guest', undefined, undefined, 'POST');
  const [{ id }] = await rows('select id from iam.account where public_code = $1', [body.account.code]);
  return { token: body.token, code: body.account.code, id };
}
async function moderator({ state = 'active', region = null } = {}) {
  const m = await guest();
  await db.query('update iam.account set state = $2 where id = $1', [m.id, state]);
  await db.query(
    `insert into iam.account_role (account_id, role_id, admin_unit_id)
     select $1, id, $2 from iam.role where code = 'moderator'`,
    [m.id, region],
  );
  return m;
}
/** As after a real sign-in: an account is a guest until it has one. */
async function signIn(who) {
  await db.query(`insert into iam.identity (account_id, provider, subject) values ($1, 'google', $2)`, [
    who.id,
    who.id,
  ]);
  await db.query(`update iam.account set state = 'active' where id = $1`, [who.id]);
}
const report = (by, about, category = 'insult', body) =>
  post('/reports', by.token, { player: about.code, subject: 'behaviour', category, body });
/** A decision as the panel sends it: about what was just read. */
const decide = async (who, id, body) => {
  const { latest } = (await call(`/mod/cases/${id}`, who.token)).body;
  return post(`/mod/cases/${id}`, who.token, { seen: latest, ...body });
};
const caseOf = async (about) =>
  (await rows('select * from social.moderation_case where target_account_id = $1 order by id', [about.id])).at(-1);

test('reports: checked, gathered in one case for each player, urgent ones first', async () => {
  const [a, b, c] = [await guest(), await guest(), await guest()];
  assert.equal((await post('/reports', undefined, {})).status, 401);
  assert.equal((await report(a, a)).status, 400);
  assert.equal((await report(a, { code: 'NOBODY' })).status, 404);
  assert.equal((await report(a, c, 'rudeness')).status, 400);
  assert.equal((await report(a, c, 'insult', 'a\u0000b')).status, 400);
  assert.equal((await report(a, c, 'insult', 'x'.repeat(1001))).status, 400);

  const first = await report(a, c, 'insult', 'rude in the street');
  assert.deepEqual([first.status, first.body], [201, undefined]);
  assert.deepEqual(await report(a, c), first, 'the same thing said twice is answered alike');
  assert.equal((await caseOf(c)).priority, 3);
  assert.equal((await report(b, c, 'child_safety')).status, 201);
  const found = await caseOf(c);
  assert.equal(found.priority, 1);
  assert.ok(found.due_at - Date.now() < 25 * 3_600_000, 'a day, not a week');
  const counted = await rows('select case_id from social.report where target_account_id = $1 and case_id is not null', [
    c.id,
  ]);
  assert.deepEqual([counted.length, new Set(counted.map((r) => r.case_id)).size], [2, 1]);

  // many at the same moment make one case
  const d = await guest();
  const together = await Promise.all([report(a, d), report(b, d), report(c, d, 'spam'), report(a, d, 'hate')]);
  assert.deepEqual(
    together.map((r) => r.status),
    [201, 201, 201, 201],
  );
  const cases = await rows('select id from social.moderation_case where target_account_id = $1', [d.id]);
  assert.equal(cases.length, 1);
});

test('reports are limited for one account', async () => {
  const [a, b] = [await guest(), await guest()];
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await report(a, b)).status);
  assert.deepEqual([statuses.slice(0, 10).every((s) => s === 201), statuses[10]], [true, 429]);
});

test('a block ends a friendship, whichever of the two asked for it', async () => {
  const [a, b, c] = [await guest(), await guest(), await guest()];
  for (const [from, to] of [
    [a, b],
    [c, a],
    [b, c],
  ])
    await db.query(`insert into social.friendship (requester_id, addressee_id, state) values ($1, $2, 'accepted')`, [
      from.id,
      to.id,
    ]);
  assert.equal((await post(`/blocks/${a.code}`, b.token)).status, 204);
  assert.equal((await post(`/blocks/${c.code}`, a.token)).status, 204);
  const left = await rows('select requester_id, addressee_id from social.friendship where requester_id = any($1)', [
    [a.id, b.id, c.id],
  ]);
  assert.deepEqual(left, [{ requester_id: b.id, addressee_id: c.id }]);
  // by the code of a visit the record stays: who is gone from one's friends would say whose code it was
  const code = guestCodes(signingKey(process.env.TICKET_PRIVATE_KEY)).seal(c.id, Math.floor(Date.now() / 86_400_000));
  assert.equal((await post(`/blocks/${code}`, b.token)).status, 204);
  assert.equal(
    (await rows('select 1 from social.friendship where requester_id = $1 and addressee_id = $2', [b.id, c.id])).length,
    1,
  );
});

test('the decisions are listed newest first, each with when it was made', async () => {
  const [a, one, two, mod] = [await guest(), await guest(), await guest(), await moderator()];
  for (const about of [one, two]) await report(a, about, 'insult');
  const [first, second] = [(await caseOf(one)).id, (await caseOf(two)).id];
  assert.equal((await decide(mod, first, {})).status, 200);
  assert.equal((await decide(mod, second, { sanction: { kind: 'warning', reason: 'x' } })).status, 200);
  const done = (await call('/mod/cases?state=done', mod.token)).body;
  assert.deepEqual(
    done.slice(0, 2).map((c) => [c.id, c.state]),
    [
      [second, 'decided'],
      [first, 'closed'],
    ],
  );
  assert.ok(done.every((c, i) => c.at && (i === 0 || c.at <= done[i - 1].at)));
  assert.deepEqual((await call('/mod/cases?state=done&page=1000', mod.token)).body, []);
  assert.equal((await call('/mod/cases?state=open', mod.token)).body.at(0)?.at, undefined);
});

test('the game server is told at once who changed their blocks', async () => {
  const [a, b] = [await guest(), await guest()];
  const told = [];
  const hear = (n) => told.push(n.payload);
  db.on('notification', hear);
  await db.query('listen moderation');
  const heard = async (times) => {
    for (let i = 0; i < 100 && told.length < times; i++) await db.query('select 1');
    assert.deepEqual(told, Array(times).fill(a.id));
  };
  await post(`/blocks/${b.code}`, a.token);
  await heard(1);
  await call(`/blocks/${b.code}`, a.token, undefined, 'DELETE');
  await heard(2);
  await db.query('unlisten moderation');
  db.off('notification', hear);
});

test('a sanction given or lifted is told to the game server at once: a banned player is out within a second', async () => {
  const [reporter, second, bad, mod, judge] = [
    ...[await guest(), await guest(), await guest()],
    ...[await moderator(), await moderator()],
  ];
  // only the word from the service can do it here: the game server's own look comes after a quarter of an hour
  const game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 2, city: 'test', spawn: [0, 0.6, 0, 0] },
    identify: ticketIdentify(createPublicKey(signingKey(process.env.TICKET_PRIVATE_KEY))),
    features: [moderationFeature({ url: process.env.TEST_GAME_DATABASE_URL, everySeconds: 1000 })],
  });
  const told = [];
  const hear = (n) => n.channel === 'moderation' && told.push(n.payload);
  db.on('notification', hear);
  await db.query('listen moderation');
  const heard = async (times) => {
    for (let i = 0; i < 100 && told.length < times; i++) await db.query('select 1');
    assert.deepEqual(told, Array(times).fill(bad.id));
  };
  const give = async (by, sanction) => {
    await report(by, bad, 'threat');
    const made = await decide(mod, (await caseOf(bad)).id, { sanction });
    assert.equal(made.status, 200);
    return made.body.sanction;
  };
  try {
    const line = await connect(game.port);
    line.hello((await post('/game/ticket', bad.token)).body.ticket);
    await line.welcome();
    const ban = await give(reporter, { kind: 'permanent_ban', reason: 'why' });
    await until(() => line.slow.find((m) => m.type === 'error' && m.code === 'banned'), 'put out', 1000);
    // the page is refused at the door, and the account window reads why
    assert.equal((await post('/game/ticket', bad.token)).status, 403);
    assert.deepEqual((await mine(bad))[0].reason, { uz: 'why' });
    await heard(1);
    await post(`/me/sanctions/${ban}/appeal`, bad.token, { body: 'it was not me' });
    const [{ id }] = await rows('select id from social.appeal where sanction_id = $1', [ban]);
    assert.equal((await post(`/mod/appeals/${id}`, judge.token, { state: 'overturned' })).status, 204);
    await heard(2);
    const mute = await give(second, { kind: 'text_mute', hours: 1, reason: 'x' });
    await heard(3);
    assert.equal((await post(`/mod/sanctions/${mute}/lift`, judge.token, { reason: 'x' })).status, 204);
    await heard(4);
  } finally {
    await db.query('unlisten moderation');
    db.off('notification', hear);
    await game.stop();
  }
});

test('a line that was heard can be reported by what came with it, also after its sender has gone', async () => {
  const [speaker, hearer] = [await guest(), await guest()];
  // only who has said their age chats
  await db.query(`update iam.account set birth_date = '2000-05-05' where id = any($1::uuid[])`, [
    [speaker.id, hearer.id],
  ]);
  const game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 2, city: 'test', spawn: [0, 0.6, 0, 0], chatAfter: 100 },
    identify: ticketIdentify(createPublicKey(signingKey(process.env.TICKET_PRIVATE_KEY))),
    features: [moderationFeature({ url: process.env.TEST_GAME_DATABASE_URL, everySeconds: 1000 })],
  });
  try {
    const enter = async (who) => {
      const line = await connect(game.port);
      line.hello((await post('/game/ticket', who.token)).body.ticket);
      await line.welcome();
      return line;
    };
    const [there, gone] = [await enter(hearer), await enter(speaker)];
    // the game server reads their rules as they join, and until then keeps them apart
    await new Promise((ok) => setTimeout(ok, 1000));
    gone.say({ type: 'chat', text: 'said and gone' });
    const said = await until(() => there.slow.find((m) => m.type === 'chat'), 'heard');
    gone.ws.close();
    await until(() => there.slow.some((m) => m.type === 'gone' && m.ids.includes(said.from)), 'gone');
    // a guest's code is the closed one, as on their car
    assert.match(said.code, SEALED);
    assert.equal((await report(hearer, { code: said.code }, 'threat')).status, 201);
    const kept = async () =>
      (await rows('select heard from social.report where reporter_id = $1', [hearer.id]))[0]?.heard;
    let heard;
    for (let i = 0; i < 100 && !(heard = await kept()); i++) await new Promise((ok) => setTimeout(ok, 20));
    assert.deepEqual(
      heard.map((l) => l.text),
      ['said and gone'],
    );
  } finally {
    await game.stop();
  }
});

test('blocks: kept, listed and taken back', async () => {
  const [a, b] = [await guest(), await guest()];
  assert.equal((await post(`/blocks/${a.code}`, a.token)).status, 400);
  assert.equal((await post('/blocks/NOBODY', a.token)).status, 404);
  assert.equal((await post('/blocks/%27%20or%201', a.token)).status, 404);
  assert.equal((await post(`/blocks/${b.code}`, a.token)).status, 204);
  assert.equal((await post(`/blocks/${b.code}`, a.token)).status, 204);
  assert.deepEqual(
    (await call('/blocks', a.token)).body.map((x) => x.code),
    [b.code],
  );
  assert.deepEqual((await call('/blocks', b.token)).body, []);
  assert.equal((await call(`/blocks/${b.code}`, a.token, undefined, 'DELETE')).status, 204);
  assert.deepEqual((await call('/blocks', a.token)).body, []);
});

test('a suspension: given by a moderator, no ticket, appealed, taken back', async () => {
  const [reporter, bad, other] = [await guest(), await guest(), await guest()];
  const mod = await moderator();
  await report(reporter, bad, 'threat', 'said a threat');
  const { id } = await caseOf(bad);

  // only a real account with the role for the whole city sees or decides anything
  const [{ id: district }] = await rows(
    `insert into geo.admin_unit (level, name) values ('district', '{"uz":"x"}') returning id`,
  );
  for (const who of [reporter, bad, await moderator({ state: 'guest' }), await moderator({ region: district })]) {
    assert.equal((await call('/mod/cases', who.token)).status, 403);
    assert.equal((await call(`/mod/cases/${id}`, who.token)).status, 403);
    assert.equal((await post(`/mod/cases/${id}`, who.token, { seen: randomUUID() })).status, 403);
    assert.equal((await call('/mod/appeals', who.token)).status, 403);
    assert.equal((await post(`/mod/appeals/${id}`, who.token, { state: 'upheld' })).status, 403);
    assert.equal((await post(`/mod/sanctions/${id}/lift`, who.token, { reason: 'x' })).status, 403);
  }
  const row = (await call('/mod/cases', mod.token)).body.find((c) => c.id === id);
  const shown = (await call(`/mod/cases/${id}`, mod.token)).body;
  // both are guests: a label of this case instead of the code, and no number in the name
  const [label, by] = [shown.player, shown.reports[0].reporter];
  for (const l of [label, by]) assert.match(l, /^#[0-9A-F]{6}$/);
  assert.notEqual(label, by);
  assert.deepEqual(
    [row.player, row.name, shown.name, shown.reports[0].body],
    [label, 'Mehmon', 'Mehmon', 'said a threat'],
  );
  assert.equal((await call('/mod/cases/1', mod.token)).status, 400);
  assert.equal((await call(`/mod/cases/${randomUUID()}`, mod.token)).status, 404);
  assert.equal((await call('/mod/cases?state=all', mod.token)).status, 400);

  const sanction = (s) =>
    post(`/mod/cases/${id}`, mod.token, { seen: shown.latest, sanction: { reason: 'threats', ...s } });
  assert.equal((await sanction({ kind: 'suspension' })).status, 400, 'a suspension ends some day');
  assert.equal((await sanction({ kind: 'permanent_ban', hours: 1 })).status, 400);
  assert.equal((await post('/game/ticket', bad.token)).status, 201);
  const decided = await sanction({ kind: 'suspension', hours: 24 });
  assert.equal(decided.status, 200);
  assert.equal((await sanction({ kind: 'warning' })).status, 409, 'a case is decided once');
  assert.deepEqual((await post('/game/ticket', bad.token)).body.message, 'suspended');

  // the suspended player still reads why, and appeals once
  const [mine] = (await call('/me/sanctions', bad.token)).body;
  assert.deepEqual([mine.kind, mine.reason.uz, mine.appeal], ['suspension', 'threats', null]);
  assert.ok(new Date(mine.until) - new Date(mine.from) === 24 * 3_600_000);
  assert.equal((await post(`/me/sanctions/${mine.id}/appeal`, other.token, { body: 'not mine' })).status, 404);
  assert.equal((await post(`/me/sanctions/${mine.id}/appeal`, bad.token, { body: ' ' })).status, 400);
  assert.equal((await post(`/me/sanctions/${mine.id}/appeal`, bad.token, { body: 'it was a joke' })).status, 201);
  assert.equal((await post(`/me/sanctions/${mine.id}/appeal`, bad.token, { body: 'again' })).status, 409);
  assert.equal((await caseOf(bad)).state, 'appealed');

  // the appeal of this case's sanction carries the case's labels
  const appeal = (await call('/mod/appeals', mod.token)).body.find((a) => a.player === label);
  assert.equal(appeal.body, 'it was a joke');
  // shown with what it was given for, and to the one who gave it as theirs: not to be judged by them
  assert.deepEqual(
    [appeal.own, appeal.name.length > 0, appeal.reports.map((r) => [r.reporter, r.body])],
    [true, true, [[by, 'said a threat']]],
  );
  const refused = await post(`/mod/appeals/${appeal.id}`, mod.token, { state: 'upheld' });
  assert.deepEqual([refused.status, refused.body.message], [403, 'a sanction you gave is for somebody else']);
  const judge = await moderator();
  assert.equal((await call('/mod/appeals', judge.token)).body.find((a) => a.id === appeal.id).own, false);
  assert.equal((await post(`/mod/appeals/${appeal.id}`, judge.token, { state: 'overturned' })).status, 204);
  assert.equal((await post(`/mod/appeals/${appeal.id}`, judge.token, { state: 'upheld' })).status, 409);
  assert.equal((await post('/game/ticket', bad.token)).status, 201);
  assert.equal((await caseOf(bad)).state, 'closed');
  const audit = await rows('select action, actor_id from iam.audit where subject_id = any($1) order by at, id', [
    [id, appeal.id],
  ]);
  // the refused looks of others are not the moderator's; what the moderator looked at and did is all there
  assert.deepEqual(
    audit.map((a) => a.action),
    ['moderation.view', 'moderation.decide', 'moderation.appeal'],
  );
  assert.deepEqual(
    audit.map((a) => a.actor_id),
    [mod.id, mod.id, judge.id],
  );
  const listed = await rows(`select subject_kind from iam.audit where actor_id = $1 and action = 'moderation.list'`, [
    mod.id,
  ]);
  assert.deepEqual(listed.map((l) => l.subject_kind).sort(), ['appeal', 'moderation_case']);
  await assert.rejects(db.query('delete from iam.audit where actor_id = $1', [mod.id]), 'the log is not to be changed');
});

test('a moderator does not judge themselves, and reports that do not hold close the case', async () => {
  const [a, mod] = [await guest(), await moderator()];
  await report(a, mod);
  const { id } = await caseOf(mod);
  // who reported them is for somebody else to read
  assert.ok(!(await call('/mod/cases', mod.token)).body.some((c) => c.id === id));
  const read = await call(`/mod/cases/${id}`, mod.token);
  assert.deepEqual([read.status, read.body.message], [403, 'a case about you is for somebody else']);
  assert.equal((await post(`/mod/cases/${id}`, mod.token, { seen: randomUUID() })).status, 403);
  assert.equal((await caseOf(mod)).state, 'open', 'nothing of the refused decision stays');
  const second = await moderator();
  assert.deepEqual((await decide(second, id)).body, {});
  assert.equal((await caseOf(mod)).state, 'closed');
  // a later report opens a new case
  await report(a, mod, 'spam');
  const all = await rows('select state from social.moderation_case where target_account_id = $1', [mod.id]);
  assert.equal(all.length, 2);

  // nor is their own appeal theirs to read
  const given = await decide(second, (await caseOf(mod)).id, { sanction: { kind: 'warning', reason: 'x' } });
  assert.equal((await post(`/me/sanctions/${given.body.sanction}/appeal`, mod.token, { body: 'no' })).status, 201);
  const { id: appeal } = (await rows('select id from social.appeal where sanction_id = $1', [given.body.sanction]))[0];
  assert.ok(!(await call('/mod/appeals', mod.token)).body.some((x) => x.id === appeal));
  assert.equal((await post(`/mod/appeals/${appeal}`, mod.token, { state: 'overturned' })).status, 403);
  assert.equal((await post(`/mod/sanctions/${given.body.sanction}/lift`, mod.token, { reason: 'x' })).status, 403);
});

const casesOf = (about) =>
  rows('select id, state, priority from social.moderation_case where target_account_id = $1 order by created_at', [
    about.id,
  ]);

test('nothing is decided about a report the moderator has not read', async () => {
  const [a, b, about, mod] = [await guest(), await guest(), await guest(), await moderator()];
  await report(a, about, 'insult', 'rude');
  const { id } = await caseOf(about);
  const seen = (await call(`/mod/cases/${id}`, mod.token)).body.latest;
  await report(b, about, 'child_safety', 'asked a child where they live');
  const late = await post(`/mod/cases/${id}`, mod.token, { seen });
  assert.deepEqual([late.status, late.body.message], [409, 'a newer report']);
  assert.equal((await post(`/mod/cases/${id}`, mod.token, {})).status, 400);
  const sanction = { kind: 'warning', reason: 'x' };
  assert.equal((await post(`/mod/cases/${id}`, mod.token, { seen: randomUUID(), sanction })).status, 409);
  assert.equal((await caseOf(about)).state, 'open');
  const now = (await call(`/mod/cases/${id}`, mod.token)).body;
  assert.equal(now.reports[0].category, 'child_safety', 'a danger comes before manners');

  // a sanction stands on what was read; what was not gets a case of its own, so a flood holds nothing back
  assert.equal((await post(`/mod/cases/${id}`, mod.token, { seen, sanction })).status, 200);
  const [first, next] = await casesOf(about);
  const [{ after }] = await rows(`select after from iam.audit where subject_id = $1 and action = 'moderation.decide'`, [
    id,
  ]);
  const held = await rows('select id from social.report where case_id = $1', [next.id]);
  assert.deepEqual([after.seen, after.moved], [seen, { case: next.id, reports: held.map((r) => r.id) }]);
  assert.deepEqual([first.state, next.state, next.priority], ['decided', 'open', 1]);
  const moved = (await call(`/mod/cases/${next.id}`, mod.token)).body;
  assert.deepEqual(
    moved.reports.map((r) => r.body),
    ['asked a child where they live'],
  );
  assert.equal((await post(`/mod/cases/${next.id}`, mod.token, { seen: moved.latest })).status, 200);
  const twice = await post(`/mod/cases/${next.id}`, mod.token, { seen: moved.latest });
  assert.deepEqual([twice.status, twice.body.message], [409, 'no such open case']);
});

test('what does not fit on the page a moderator reads is not closed with it', async () => {
  const [a, about, mod] = [await guest(), await guest(), await moderator()];
  await report(a, about, 'threat', 'first');
  const { id } = await caseOf(about);
  await db.query(
    `insert into social.report (reporter_id, target_account_id, subject, category, case_id, counted_at)
     select $1, $2, 'behaviour', 'insult', $3, now() + make_interval(secs => n) from generate_series(1, 200) n`,
    [a.id, about.id, id],
  );
  const read = (await call(`/mod/cases/${id}`, mod.token)).body;
  assert.deepEqual([read.reports.length, read.reports[0].category], [200, 'threat']);
  assert.equal((await post(`/mod/cases/${id}`, mod.token, { seen: read.latest })).status, 200);
  const held = await Promise.all(
    (await casesOf(about)).map(async (c) => [
      c.state,
      (await rows('select 1 from social.report where case_id = $1', [c.id])).length,
    ]),
  );
  assert.deepEqual(held, [
    ['closed', 200],
    ['open', 1],
  ]);
});

test('who reported does not judge', async () => {
  const [about, reporting, other] = [await guest(), await moderator(), await moderator()];
  await report(reporting, about, 'insult');
  const { id } = await caseOf(about);
  const refused = await decide(reporting, id, { sanction: { kind: 'warning', reason: 'x' } });
  assert.deepEqual([refused.status, refused.body.message], [403, 'a player you reported is for somebody else']);
  const made = await decide(other, id, { sanction: { kind: 'warning', reason: 'x' } });
  assert.equal((await post(`/me/sanctions/${made.body.sanction}/appeal`, about.token, { body: 'no' })).status, 201);
  const appeal = (await call('/mod/appeals', reporting.token)).body.find((x) => x.case === id);
  assert.equal(appeal.own, true);
  assert.equal((await post(`/mod/appeals/${appeal.id}`, reporting.token, { state: 'upheld' })).status, 403);
  const third = await moderator();
  assert.equal(appeal.total, 1);
  assert.equal((await post(`/mod/appeals/${appeal.id}`, third.token, { state: 'upheld' })).status, 204);
});

test('a report bars from judging the player for a year, in any case and past the cap', async () => {
  const [about, a, mod, crowded] = [await guest(), await guest(), await moderator(), await moderator()];
  const warn = { sanction: { kind: 'warning', reason: 'x' } };
  await report(mod, about, 'insult', 'mine');
  // past the reports of a day about one player: this one joins no case
  for (const body of ['one', 'two', 'three']) await report(crowded, about, 'spam', body);
  await report(crowded, about, 'hate', 'four');
  const first = (await caseOf(about)).id;
  await db.query('delete from social.report where reporter_id = $1 and case_id is not null', [crowded.id]);
  assert.equal((await decide(await moderator(), first, {})).status, 200);
  await report(a, about, 'cheating', 'flies');
  const { id } = await caseOf(about);
  assert.notEqual(id, first);
  assert.equal((await decide(mod, id, warn)).status, 403, 'their report was dismissed in an earlier case');
  assert.equal((await decide(crowded, id, warn)).status, 403, 'their report joined no case');
  await db.query(`update social.report set created_at = now() - interval '366 days' where reporter_id = any($1)`, [
    [mod.id, crowded.id],
  ]);
  assert.equal((await decide(mod, id, warn)).status, 200);
});

/** A player with a sanction of this kind, and who gave it. */
async function sanctioned(kind, hours) {
  const [reporter, bad, mod] = [await guest(), await guest(), await moderator()];
  await report(reporter, bad, 'threat');
  const { id } = await caseOf(bad);
  const made = await decide(mod, id, { sanction: { kind, hours, reason: 'x' } });
  return { bad, mod, sanction: made.body.sanction };
}
const mine = async (who) => (await call('/me/sanctions', who.token)).body;

test('any moderator takes a sanction back, with a reason that stays', async () => {
  const { bad, mod, sanction } = await sanctioned('permanent_ban');
  await post(`/me/sanctions/${sanction}/appeal`, bad.token, { body: 'please' });
  const other = await moderator();
  const lift = (who, body = { reason: 'the wrong player' }) => post(`/mod/sanctions/${sanction}/lift`, who.token, body);
  assert.equal((await lift(other, {})).status, 400);
  assert.equal((await lift(other, { reason: ' ' })).status, 400);
  assert.equal((await post(`/mod/sanctions/${randomUUID()}/lift`, other.token, { reason: 'x' })).status, 404);
  assert.equal((await post('/game/ticket', bad.token)).status, 403);
  assert.equal((await lift(other)).status, 204);
  assert.equal((await post('/game/ticket', bad.token)).status, 201);
  const [shown] = await mine(bad);
  assert.deepEqual([shown.revokedAt !== null, shown.appeal, shown.mayAppeal], [true, 'overturned', false]);
  assert.equal((await caseOf(bad)).state, 'closed');
  const again = await lift(mod);
  assert.deepEqual([again.status, again.body.message], [409, 'already lifted']);
  const [logged] = await rows(
    `select actor_id, after from iam.audit where action = 'moderation.lift' and subject_id = $1`,
    [sanction],
  );
  assert.deepEqual([logged.actor_id, logged.after.reason], [other.id, 'the wrong player']);
});

test('a permanent ban can be appealed once more, a month after being upheld', async () => {
  for (const [kind, hours, again] of [
    ['permanent_ban', undefined, true],
    ['suspension', 2400, false],
  ]) {
    const { bad, sanction } = await sanctioned(kind, hours);
    const judge = await moderator();
    const appeal = () => post(`/me/sanctions/${sanction}/appeal`, bad.token, { body: 'please' });
    const uphold = async () => {
      const { id } = (
        await rows(`select id from social.appeal where sanction_id = $1 and state = 'pending'`, [sanction])
      )[0];
      assert.equal((await post(`/mod/appeals/${id}`, judge.token, { state: 'upheld' })).status, 204);
    };
    const monthPasses = () =>
      db.query(`update social.appeal set decided_at = decided_at - interval '31 days' where sanction_id = $1`, [
        sanction,
      ]);
    assert.equal((await mine(bad))[0].mayAppeal, true);
    assert.equal((await appeal()).status, 201);
    assert.equal((await mine(bad))[0].mayAppeal, false);
    await uphold();
    assert.equal((await appeal()).status, 409, 'not at once');
    await monthPasses();
    assert.deepEqual([(await mine(bad)).length, (await mine(bad))[0].mayAppeal], [1, again], kind);
    assert.equal((await appeal()).status, again ? 201 : 409, kind);
    if (!again) continue;
    assert.equal((await mine(bad))[0].appeal, 'pending', 'the later appeal is the one shown');
    await uphold();
    await monthPasses();
    assert.equal((await appeal()).status, 409, 'and there is no third');
  }
});

test('a token of an old sign-in moderates nothing', async () => {
  const [mod, player] = [await moderator(), await guest()];
  const age = (who, hours) =>
    db.query('update iam.session set created_at = now() - make_interval(hours => $2) where account_id = $1', [
      who.id,
      hours,
    ]);
  await age(mod, 11);
  assert.equal((await call('/mod/cases', mod.token)).status, 200);
  await age(mod, 13);
  await age(player, 13);
  for (const [path, body] of [
    ['/mod/cases'],
    [`/mod/cases/${randomUUID()}`],
    [`/mod/cases/${randomUUID()}`, { seen: randomUUID() }],
    ['/mod/appeals'],
    [`/mod/appeals/${randomUUID()}`, { state: 'upheld' }],
    [`/mod/sanctions/${randomUUID()}/lift`, { reason: 'x' }],
  ]) {
    const send = (who) => (body ? post(path, who.token, body) : call(path, who.token));
    const stale = await send(mod);
    assert.deepEqual([stale.status, stale.body.message], [403, 'sign in again first'], path);
    // somebody without the right hears nothing about sign-ins
    const stranger = await send(player);
    assert.equal(stranger.status, 403, path);
    assert.notEqual(stranger.body.message, 'sign in again first', path);
  }
});

test('the queue: signed-in reporters first, pages; a suspended player reports nobody', async () => {
  const mod = await moderator();
  const [guestSays, realSays, one, two] = [await guest(), await guest(), await guest(), await guest()];
  await signIn(realSays);
  await report(guestSays, one, 'child_safety');
  await report(realSays, two, 'child_safety');
  const ids = (await call('/mod/cases', mod.token)).body.map((c) => c.id);
  assert.ok(ids.indexOf((await caseOf(two)).id) < ids.indexOf((await caseOf(one)).id), 'the guest report is later');
  assert.deepEqual((await call('/mod/cases?page=7', mod.token)).body, []);
  assert.equal((await call('/mod/cases?page=-1', mod.token)).status, 400);
  assert.equal((await call('/mod/cases?page=x', mod.token)).status, 400);

  await db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, 'suspension', '{"uz":"x"}', tstzrange(now(), null))`,
    [guestSays.id],
  );
  assert.equal((await report(guestSays, two)).status, 403);
});

test('a report that meets a decision under way goes into a new case', async () => {
  const [a, b, about] = [await guest(), await guest(), await guest()];
  await report(a, about);
  const first = await caseOf(about);
  await db.query('begin');
  await db.query("update social.moderation_case set state = 'closed' where id = $1", [first.id]);
  const late = report(b, about);
  await new Promise((r) => setTimeout(r, 300));
  await db.query('commit');
  assert.equal((await late).status, 201);
  const second = await caseOf(about);
  assert.notEqual(second.id, first.id);
  assert.equal((await rows('select 1 from social.report where case_id = $1', [second.id])).length, 1);
});

test('the block list has an end, also for requests sent together', async () => {
  const a = await guest();
  await db.query(
    `with made as (
       insert into iam.account (public_code) select 'BL' || upper(substr(md5($1 || i::text), 1, 10))
       from generate_series(1, 499) i returning id)
     insert into iam.block (account_id, blocked_id) select $1::uuid, id from made`,
    [a.id],
  );
  const more = [await guest(), await guest(), await guest()];
  const statuses = await Promise.all(more.map(async (m) => (await post(`/blocks/${m.code}`, a.token)).status));
  assert.deepEqual(statuses.sort(), [204, 409, 409]);
});

test('a guest is reported and muted like anybody, and may log out', async () => {
  const [reporter, bad] = [await guest(), await guest()];
  const mod = await moderator();
  // the same words again are one report; new words are added to the open case
  const count = async () =>
    (await rows('select 1 from social.report where target_account_id = $1 and case_id is not null', [bad.id])).length;
  assert.equal((await report(reporter, bad, 'insult', 'rude once')).status, 201);
  await report(reporter, bad, 'insult', 'rude once');
  await report(reporter, bad, 'insult');
  assert.equal(await count(), 1);
  await report(reporter, bad, 'insult', 'and again later');
  assert.equal(await count(), 2);
  const { id } = await caseOf(bad);
  const said = (await call(`/mod/cases/${id}`, mod.token)).body.reports.map((r) => r.body).sort();
  assert.deepEqual(said, ['and again later', 'rude once']);

  // after five from one reporter only a new kind of complaint is added
  await db.query(`update social.report set counted_at = now() - interval '2 days' where target_account_id = $1`, [
    bad.id,
  ]);
  for (const body of ['three', 'four', 'five']) await report(reporter, bad, 'insult', body);
  await db.query(`update social.report set counted_at = now() - interval '2 days' where target_account_id = $1`, [
    bad.id,
  ]);
  assert.equal(await count(), 5);
  assert.equal((await report(reporter, bad, 'insult', 'six')).status, 201);
  assert.equal(await count(), 5);
  await report(reporter, bad, 'threat', 'worse');
  assert.equal(await count(), 6);

  // a report or a removal holds the account's row: the decision waits for it and does not slip past. Held here only as
  // strongly as the decision itself asks: a `for update` would stop the sanction's foreign key, lock or no lock
  await db.query('begin');
  await db.query('select 1 from iam.account where id = $1 for no key update', [bad.id]);
  let decided = false;
  const muted = decide(mod, id, { sanction: { kind: 'text_mute', hours: 24, reason: 'x' } });
  void muted.then(() => (decided = true));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(decided, false);
  await db.query('rollback');
  assert.equal((await muted).status, 200);
  // nobody is kept signed in: on a shared computer the next child would get the sanction
  assert.equal((await post('/auth/logout', bad.token)).status, 204);
});

test('a member is reported by the code of a visit, which those who are not told their code get', async () => {
  const [me, them] = [await guest(), await guest()];
  const visit = async () => {
    const { ticket } = (await post('/game/ticket', them.token)).body;
    return JSON.parse(Buffer.from(ticket.split('.')[0], 'base64url'));
  };
  assert.equal((await visit()).veil, undefined, 'a guest has one code, of the visit already');
  await db.query(`update iam.account set state = 'active' where id = $1`, [them.id]);
  const [first, second] = [await visit(), await visit()];
  assert.equal(first.code, them.code);
  assert.match(first.veil, SEALED);
  assert.notEqual(first.veil, second.veil);
  assert.equal((await report(me, { code: first.veil }, 'other', 'rams me')).status, 201);
  assert.equal((await rows('select 1 from social.report where target_account_id = $1', [them.id])).length, 1);
});

test('nothing tells that two codes are one person, or whose they were after signing in', async () => {
  const [me, them] = [await guest(), await guest()];
  const visit = async () => {
    const { ticket } = (await post('/game/ticket', them.token)).body;
    return JSON.parse(Buffer.from(ticket.split('.')[0], 'base64url')).code;
  };
  const [first, second] = [await visit(), await visit()];
  assert.match(first, SEALED);
  assert.notEqual(first, second);
  assert.ok(!first.includes(them.code));
  const joined = async () =>
    (await rows('select 1 from social.report where target_account_id = $1 and case_id is not null', [them.id])).length;
  const exported = async () => (await call('/me/export', me.token)).body;

  // the second visit is one person to the moderators, and looks like any other to the reporter
  const reported = await report(me, { code: first }, 'insult', 'rude');
  assert.deepEqual(await report(me, { code: second }, 'insult', 'rude'), reported);
  assert.equal(await joined(), 1);
  assert.equal((await exported()).reports.length, 2);

  // a block for each code, and the public code reaches neither
  assert.equal((await post(`/blocks/${first}`, me.token)).status, 204);
  assert.equal((await post(`/blocks/${second}`, me.token)).status, 204);
  assert.equal((await post(`/blocks/${second}`, me.token)).status, 204);
  assert.equal((await call(`/blocks/${them.code}`, me.token, undefined, 'DELETE')).status, 204);
  const listed = async () => (await call('/blocks', me.token)).body;
  assert.deepEqual(
    (await listed()).map((b) => [b.name, b.code]),
    [
      ['Mehmon', second],
      ['Mehmon', first],
    ],
  );

  // signed in later, then taken back and blocked again with the old code: still nothing
  await db.query(`update iam.account set state = 'active' where id = $1`, [them.id]);
  await db.query(`insert into iam.identity (account_id, provider, subject) values ($1, 'google', $2)`, [
    them.id,
    randomUUID(),
  ]);
  assert.equal((await call(`/blocks/${first}`, me.token, undefined, 'DELETE')).status, 204);
  assert.equal((await post(`/blocks/${first}`, me.token)).status, 204);
  await report(me, { code: first }, 'spam', 'again');
  const out = await exported();
  assert.ok(!JSON.stringify([await listed(), out]).includes(them.code));
  assert.deepEqual(new Set([...out.reports.map((r) => r.about), ...out.blocks.map((b) => b.code)]), new Set([null]));

  const codes = guestCodes(signingKey(process.env.TICKET_PRIVATE_KEY));
  const old = codes.seal(them.id, Math.floor(Date.now() / 86_400_000) - 31);
  const changed = `${first.slice(0, 20)}${first[20] === 'A' ? 'B' : 'A'}${first.slice(21)}`;
  for (const code of [old, changed, 'A'.repeat(62)]) {
    assert.equal((await report(me, { code })).status, 400, code);
    assert.equal((await post(`/blocks/${code}`, me.token)).status, 400, code);
  }
  // a block outlives its code: the entry can still be taken back
  await db.query('update iam.block set guest_code = $2 where guest_code = $1', [second, old]);
  assert.equal((await call(`/blocks/${old}`, me.token, undefined, 'DELETE')).status, 204);
  assert.equal((await call(`/blocks/${first}`, me.token, undefined, 'DELETE')).status, 204);
  assert.deepEqual(await listed(), []);
});

test('words about a danger to a child always reach a moderator', async () => {
  const [child, adult] = [await guest(), await guest()];
  const words = async () =>
    (
      await rows(
        `select r.body from social.report r join social.moderation_case c on c.id = r.case_id
         where r.reporter_id = $1 and c.state = 'open' and r.category = 'child_safety' order by r.counted_at`,
        [child.id],
      )
    ).map((r) => r.body);
  for (const category of ['insult', 'spam', 'hate', 'child_safety']) await report(child, adult, category);
  await report(child, adult, 'child_safety', 'asks for my address');
  assert.deepEqual(await words(), [null, 'asks for my address']);
  // past five in one case, and on the day a case was closed
  await report(child, adult, 'child_safety', 'asks me to meet');
  assert.equal((await words()).length, 3);
  await db.query(`update social.moderation_case set state = 'closed' where target_account_id = $1`, [adult.id]);
  await report(child, adult, 'child_safety', 'asks me to meet tonight');
  assert.deepEqual(await words(), ['asks me to meet tonight']);
  // said before by the same code, but no case open now: it goes to the moderator again, and is still one to its author
  await db.query(`update social.moderation_case set state = 'closed' where target_account_id = $1`, [adult.id]);
  await report(child, adult, 'child_safety', 'asks for my address');
  assert.deepEqual(await words(), ['asks for my address']);
  const out = (await call('/me/export', child.token)).body.reports;
  assert.equal(out.filter((r) => r.body === 'asks for my address').length, 1);

  // twenty a day from one reporter, then they are kept but join nothing
  await db.query(
    `insert into social.report (reporter_id, target_account_id, subject, category, case_id, counted_at)
     select $1, $2, 'behaviour', 'threat', (select id from social.moderation_case where target_account_id = $2
       and state = 'open'), now() from generate_series(1, 15)`,
    [child.id, adult.id],
  );
  assert.equal((await report(child, adult, 'threat', 'one too many')).status, 201);
  assert.deepEqual(
    await rows(`select case_id from social.report where reporter_id = $1 and body = 'one too many'`, [child.id]),
    [{ case_id: null }],
  );
});

test('nobody floods one player with reports, and nothing tells a blocked player', async () => {
  const [a, b] = [await guest(), await guest()];
  const joined = async () =>
    (await rows('select 1 from social.report where target_account_id = $1 and case_id is not null', [b.id])).length;
  // past three of manners a day nothing joins the case; a danger does
  for (const category of ['insult', 'spam', 'hate', 'fraud', 'threat', 'other'])
    assert.equal((await report(a, b, category)).status, 201, category);
  assert.equal(await joined(), 4);
  assert.equal((await caseOf(b)).priority, 1);
  await report(a, b, 'insult');
  assert.equal(await joined(), 4, 'what was already said is not counted again');
  // the same again is one row with a count, not a new one
  const [row] = await rows(`select repeats from social.report where target_account_id = $1 and category = 'insult'`, [
    b.id,
  ]);
  assert.equal(row.repeats, 1);
  // closing the case does not give the day's reports of manners anew; new words about a danger open another
  await db.query(`update social.moderation_case set state = 'closed' where target_account_id = $1`, [b.id]);
  await report(a, b, 'threat', 'again');
  await report(a, b, 'insult', 'again');
  assert.equal(await joined(), 5);
  assert.equal((await caseOf(b)).state, 'open');

  await post(`/blocks/${b.code}`, a.token);
  assert.deepEqual((await call('/blocks', b.token)).body, []);
  for (const route of ['/me', '/me/sanctions'])
    assert.ok(!JSON.stringify((await call(route, b.token)).body).includes(a.code));
});

test('going back a version leaves nothing that would show a sealed guest', async () => {
  const [me, them] = [await guest(), await guest()];
  const { ticket } = (await post('/game/ticket', them.token)).body;
  const { code } = JSON.parse(Buffer.from(ticket.split('.')[0], 'base64url'));
  await post(`/blocks/${code}`, me.token);
  await report(me, { code });
  const down = await readFile(new URL('../../../db/migrations/0008_guest_marks.down.sql', import.meta.url), 'utf8');
  await db.query('begin');
  try {
    await db.query(down);
    assert.deepEqual(await rows('select 1 from iam.block where account_id = $1', [me.id]), []);
    assert.deepEqual(await rows('select target_account_id as t from social.report where reporter_id = $1', [me.id]), [
      { t: null },
    ]);
  } finally {
    await db.query('rollback');
  }
});

test('going back a version leaves no case waiting for an appeal that is gone', async () => {
  const { sanction } = await sanctioned('permanent_ban');
  await db.query(
    `insert into social.appeal (sanction_id, body, state, round) values ($1, 'x', 'upheld', 1), ($1, 'y', 'pending', 2)`,
    [sanction],
  );
  const [{ case_id: id }] = await rows('select case_id from social.sanction where id = $1', [sanction]);
  await db.query(`update social.moderation_case set state = 'appealed' where id = $1`, [id]);
  const down = await readFile(
    new URL('../../../db/migrations/0009_moderation_mistakes.down.sql', import.meta.url),
    'utf8',
  );
  await db.query('begin');
  try {
    await db.query(down);
    assert.deepEqual(await rows('select state from social.moderation_case where id = $1', [id]), [{ state: 'closed' }]);
  } finally {
    await db.query('rollback');
  }
});

test('a report is told to the game server, and the moderator sees what that wrote with it', async () => {
  const [a, c] = [await guest(), await guest()];
  const listener = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await listener.connect();
  const told = [];
  listener.on('notification', (n) => told.push(n.payload));
  await listener.query('listen report');
  await report(a, c, 'insult', 'rude');
  await report(a, c, 'insult', 'rude');
  // without words: already in the case, so it joins none, and what was heard goes to the one a moderator reads
  await report(a, c, 'insult');
  const [row] = await rows('select id from social.report where target_account_id = $1 and case_id is not null', [c.id]);
  for (let i = 0; told.length < 3 && i < 300; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(told, [row.id, row.id, row.id], 'also when the same words, or none, are said again');
  const line = { at: '2026-12-27T10:00:00.000Z', text: 'what was said' };
  await db.query('update social.report set heard = $2 where id = $1', [row.id, JSON.stringify([line])]);
  const found = await caseOf(c);
  const seen = await call(`/mod/cases/${found.id}`, (await moderator()).token);
  assert.deepEqual(seen.body.reports[0].heard, [line]);
  await listener.end();
});

test('moderators never get the lasting code or name of a guest; a signed-in player is who they are', async () => {
  const [mod, visitor, member, accuser] = [await moderator(), await guest(), await guest(), await guest()];
  await signIn(member);
  const seen = async (about) => {
    const { id } = await caseOf(about);
    const shown = (await call(`/mod/cases/${id}`, mod.token)).body;
    const reporters = shown.reports.map((r) => r.reporter);
    return {
      id,
      player: shown.player,
      name: shown.name,
      reporters,
      reporter: reporters.find((r) => r.startsWith('#')),
    };
  };
  const nameOf = async (who) =>
    (await rows('select display_name from iam.profile where account_id = $1', [who.id]))[0].display_name;

  await report(accuser, visitor);
  await report(accuser, member);
  await report(member, visitor);
  const first = await seen(visitor);
  assert.ok(first.reporters.includes(member.code), 'a signed-in reporter is who they are');
  const known = await seen(member);
  assert.deepEqual([known.player, known.name], [member.code, await nameOf(member)]);
  assert.match(known.reporter, /^#[0-9A-F]{6}$/);
  assert.notEqual(known.reporter, first.reporter, 'one reporter is not followed from case to case');

  assert.equal((await decide(mod, first.id, {})).status, 200);
  await report(accuser, visitor, 'cheating');
  // somebody who asked to be deleted is still a guest to be left alone
  await db.query(`update iam.account set state = 'deletion_requested' where id = $1`, [visitor.id]);
  const second = await seen(visitor);
  assert.notEqual(second.id, first.id);
  assert.notEqual(second.player, first.player, 'nor the reported one');
  assert.notEqual(second.reporter, first.reporter);
  assert.equal(second.name, 'Mehmon');

  const all = [
    (await call('/mod/cases', mod.token)).body,
    (await call('/mod/cases?state=done', mod.token)).body,
    (await call(`/mod/cases/${first.id}`, mod.token)).body,
    (await call(`/mod/cases/${second.id}`, mod.token)).body,
  ];
  const told = JSON.stringify(all);
  for (const who of [visitor, accuser]) {
    assert.ok(!told.includes(who.code), 'no code of a guest');
    assert.ok(!told.includes(await nameOf(who)), 'no name of a guest');
  }
  // signing in later does not tie the label somebody noted to the name and code that are theirs from now on
  await signIn(visitor);
  const old = (await call(`/mod/cases/${first.id}`, mod.token)).body;
  assert.deepEqual([old.player, old.name], [first.player, 'Mehmon']);
});

test("staff: one player's card by code or exact name, logged, and the server's figures", async () => {
  const [mod, named, other, accuser] = [await moderator(), await guest(), await guest(), await guest()];
  const name = `Öyinçi ${randomUUID().slice(0, 8)}`;
  await db.query('update iam.profile set display_name = $1 where account_id = any($2)', [name, [named.id, mod.id]]);
  await db.query(`update iam.account set birth_date = '2010-05-05' where id = $1`, [named.id]);
  await signIn(named);
  assert.equal((await report(accuser, named, 'threat')).status, 201);
  // one that joined no case is nobody's to see, and is not counted either
  await db.query(
    `insert into social.report (reporter_id, target_account_id, subject, category) values ($1, $2, 'behaviour', 'spam')`,
    [other.id, named.id],
  );
  const looks = () =>
    rows(`select actor_id, subject_id, after, ip from iam.audit where action = 'moderation.player' and actor_id = $1`, [
      mod.id,
    ]);
  const find = (query, token = mod.token) => call(`/staff/players?${new URLSearchParams(query)}`, token);

  for (const [token, status] of [
    [null, 401],
    [accuser.token, 403],
    [(await moderator({ state: 'guest' })).token, 403],
  ]) {
    assert.equal((await find({ code: named.code }, token)).status, status);
    assert.equal((await find({ name }, token)).status, status);
    assert.equal((await call('/staff/server', token)).status, status);
  }
  for (const query of ['', 'code=A&name=B', 'name=', 'name=a%00b', `name=${'x'.repeat(101)}`, 'name=a&name=b', 'all=1'])
    assert.equal((await call(`/staff/players?${query}`, mod.token)).status, 400, query);
  assert.equal((await find({ code: 'NOBODY' })).status, 404);
  assert.equal((await find({ code: mod.code })).status, 403, 'not their own');
  assert.deepEqual((await find({ name: name.slice(0, -1) })).body, { players: [], more: false }, 'not a part of one');
  assert.deepEqual((await find({ name: '%' })).body.players, []);
  assert.deepEqual(await looks(), [], 'nothing was shown');

  const card = { name, state: 'active', code: named.code, reports: 1, sanctions: [] };
  // exactly these: no birth date, no address; and the moderator's own card is left out
  assert.deepEqual((await find({ name })).body, { players: [card], more: false });
  assert.deepEqual((await find({ name: name.normalize('NFD') })).body.players, [card]);
  assert.deepEqual((await find({ code: named.code })).body.players, [card]);
  assert.deepEqual(
    (await find({ code: guestCodes(signingKey(process.env.TICKET_PRIVATE_KEY)).seal(named.id) })).body.players,
    [card],
  );
  const logged = await looks();
  assert.deepEqual(
    logged.map((l) => [l.subject_id, l.after.by, !!l.ip]),
    [
      [named.id, 'name', true],
      [named.id, 'name', true],
      [named.id, 'code', true],
      [named.id, 'code', true],
    ],
  );

  // a guest: found by a code seen in the street, never by name, and neither code nor number is told
  const theirs = `Mehmon ${randomUUID().slice(0, 8)}`;
  await db.query('update iam.profile set display_name = $1 where account_id = $2', [theirs, other.id]);
  const sealed = guestCodes(signingKey(process.env.TICKET_PRIVATE_KEY)).seal(other.id);
  for (const state of ['guest', 'deletion_requested']) {
    await db.query('update iam.account set state = $2 where id = $1', [other.id, state]);
    assert.deepEqual((await find({ name: theirs })).body.players, []);
    assert.deepEqual((await find({ code: sealed })).body.players, [
      { name: 'Mehmon', state, reports: 0, sanctions: [] },
    ]);
  }
  // names are not unique: all of them up to ten, each logged, and it says when there are more
  const many = [];
  for (let i = 0; i < 11; i++) {
    const one = await guest();
    await signIn(one);
    many.push(one.id);
  }
  const shared = `Adash ${randomUUID().slice(0, 8)}`;
  await db.query('update iam.profile set display_name = $1 where account_id = any($2)', [shared, many]);
  const before = (await looks()).length;
  const found = (await find({ name: shared })).body;
  assert.deepEqual([found.players.length, found.more], [10, true]);
  const shown = (await looks()).slice(before).map((l) => l.subject_id);
  assert.deepEqual(shown.sort(), many.slice(1).sort(), 'the newest ten');

  // the proxy keeps the public from /staff by the path's spelling: no other spelling of it may be served here
  for (const path of ['/staff;/server', '/staff%2Fserver', '/STAFF/server', '/Staff/players?name=a'])
    assert.equal((await call(path, mod.token)).status, 404, path);

  let asked = 0;
  while ((await find({ name: 'Mehmon 0000' })).status === 200) assert.ok(++asked < 30, 'misses count, up to thirty');
  assert.equal((await find({ code: named.code })).status, 429);
  assert.equal((await find({ name }, (await moderator()).token)).status, 200, 'a limit of their own');

  const { status, body } = await call('/staff/server', mod.token);
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['cores', 'database', 'disk', 'load', 'memory']);
  assert.ok(body.cores > 0 && body.load.length === 3 && body.database > 1_000_000);
  for (const of of [body.memory, body.disk]) assert.ok(of.total >= of.free && of.free > 0);
});

/** The list as the panel gets it: the page, and what comes beside it. */
async function queue(who, query = '') {
  const r = await fetch(`${url}/mod/cases${query}`, { headers: { authorization: `Bearer ${who.token}` } });
  return {
    status: r.status,
    total: Number(r.headers.get('x-total-count')),
    since: r.headers.get('x-oldest-unread-since'),
    kind: r.headers.get('x-oldest-unread-kind'),
    cases: await r.json(),
  };
}
const closeAll = () =>
  db.query("update social.moderation_case set state = 'closed' where state in ('open', 'assigned')");

test('a report keeps its network only as a mark, while its case waits and a day longer', async () => {
  const [about, a, b, c, d] = [await guest(), await guest(), await guest(), await guest(), await guest()];
  for (const [by, ip] of [
    [a, '2001:db8:1:1::1'],
    [b, '2001:db8:1:2::9'],
    [c, '2001:db8:2::1'],
    [d, '203.0.113.5'],
  ]) {
    const r = await fetch(`${url}/reports`, {
      method: 'POST',
      headers: { 'x-forwarded-for': ip, authorization: `Bearer ${by.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ player: about.code, subject: 'behaviour', category: 'insult' }),
    });
    assert.equal(r.status, 201);
  }
  const marks = async () => {
    const kept = await rows('select reporter_id, network from social.report where target_account_id = $1', [about.id]);
    return [a, b, c, d].map((who) => kept.find((r) => r.reporter_id === who.id).network);
  };
  const [ma, mb, mc, md] = await marks();
  for (const mark of [ma, mb, mc, md]) assert.match(mark, /^[\w-]{22}$/);
  assert.equal(ma, mb, 'one /48 is one network');
  assert.equal(new Set([ma, mc, md]).size, 3);

  await db.query("update social.report set counted_at = now() - interval '25 hours' where target_account_id = $1", [
    about.id,
  ]);
  await app.get(Privacy).sweep();
  assert.deepEqual(await marks(), [ma, mb, mc, md], 'kept while the case waits');

  // whoever asks for removal takes their mark with them
  assert.equal((await post('/me/delete', a.token, { confirm: a.code })).status, 200);
  await db.query("update iam.data_request set due_at = now() - interval '1 second' where account_id = $1", [a.id]);
  await app.get(Privacy).sweep();
  assert.deepEqual(await marks(), [null, mb, mc, md]);

  // the case done more than a day ago (the trigger that keeps updated_at is switched off to say so)
  await db.query('alter table social.moderation_case disable trigger user');
  await db.query(
    "update social.moderation_case set state = 'closed', updated_at = now() - interval '25 hours' where target_account_id = $1",
    [about.id],
  );
  await db.query('alter table social.moderation_case enable trigger user');
  await app.get(Privacy).sweep();
  assert.deepEqual(await marks(), [null, null, null, null]);
});

test('on one network a signed-in player goes before older guests, also before one who asked for removal', async () => {
  const mod = await moderator();
  await closeAll();
  const [older, member, one, two, three] = [await guest(), await guest(), await guest(), await guest(), await guest()];
  await report(older, one);
  await report(member, two);
  await signIn(member);
  await db.query(
    "update iam.account set created_at = now() - interval '2 years', state = 'deletion_requested' where id = $1",
    [older.id],
  );
  await db.query("update social.report set network = 'net-x' where reporter_id = any($1::uuid[])", [
    [older.id, member.id],
  ]);
  assert.deepEqual(
    (await queue(mod)).cases.map((c) => c.id),
    [(await caseOf(two)).id, (await caseOf(one)).id],
  );

  // a case about the moderator is not theirs to open, and trying does not mark it seen
  await report(three, mod);
  const about = await caseOf(mod);
  assert.equal((await call(`/mod/cases/${about.id}`, mod.token)).status, 403);
  assert.equal((await rows('select read_at from social.moderation_case where id = $1', [about.id]))[0].read_at, null);
  await closeAll();
});

test('the list takes turns: every reporter and every network before anybody’s second', async () => {
  const mod = await moderator();
  await closeAll();
  // made straight in the database: this is about the order alone
  const people = async (count, age) => {
    const made = await rows(
      `with made as (
         insert into iam.account (public_code, created_at)
         select 'Q' || upper(substr(md5(random()::text), 1, 9)), now() - $2::interval from generate_series(1, $1::int)
         returning id),
       named as (insert into iam.profile (account_id, display_name) select id, 'Mehmon' from made)
       select id from made`,
      [count, age],
    );
    return made.map((r) => r.id);
  };
  /** Each of these reports is of somebody else, so each makes a case of its own. */
  const file = async (reporters, network, count, category, priority) => {
    const about = await people(count, '1 day');
    const made = await rows(
      `with cases as (
         insert into social.moderation_case (target_account_id, priority, due_at)
         select unnest($1::uuid[]), $5, now() + interval '1 day' returning id, target_account_id)
       insert into social.report (reporter_id, target_account_id, subject, category, case_id, counted_at, network)
       select ($2::uuid[])[1 + (row_number() over () % cardinality($2::uuid[]))::int], target_account_id,
         'behaviour', $3, id, now(), $4 from cases returning case_id`,
      [about, reporters, category, network, priority],
    );
    return made.map((r) => r.case_id);
  };
  // two busy networks first: older players and graver words than the two that follow
  await file(await people(11, '2 years'), 'net-a', 100, 'child_safety', 1);
  await file(await people(11, '2 years'), 'net-b', 100, 'child_safety', 1);
  const [onBusyNetwork, byItself] = await people(2, '1 day');
  const [shared] = await file([onBusyNetwork], 'net-a', 1, 'sexual', 2);
  const [alone] = await file([byItself], 'net-c', 1, 'sexual', 2);

  const first = await queue(mod);
  assert.deepEqual([first.total, first.cases.length], [202, 100]);
  const at = (id) => first.cases.findIndex((c) => c.id === id);
  assert.equal(at(alone), 2, 'after the first of each busy network only');
  assert.equal(at(shared), 24, 'after the first of each neighbour and as many of the other network');
  const rest = [await queue(mod, '?page=1'), await queue(mod, '?page=2')];
  assert.deepEqual(
    rest.map((p) => p.cases.length),
    [100, 2],
  );
  assert.equal(new Set([first, ...rest].flatMap((p) => p.cases.map((c) => c.id))).size, 202);

  const sexual = await queue(mod, '?kind=sexual');
  assert.deepEqual([sexual.total, sexual.cases.map((c) => c.id)], [2, [alone, shared]]);
  assert.equal((await queue(mod, '?kind=child_safety')).total, 200);
  assert.equal((await queue(mod, '?kind=rudeness')).status, 400);

  // what has waited longest without being seen
  await db.query("update social.report set counted_at = now() - interval '5 days' where case_id = $1", [shared]);
  const waiting = await queue(mod);
  assert.ok(Date.now() - Date.parse(waiting.since) > 4 * 86_400_000);
  assert.equal(waiting.kind, 'sexual');
  assert.equal((await call(`/mod/cases/${shared}`, mod.token)).status, 200);
  const opened = await queue(mod);
  assert.ok(Date.now() - Date.parse(opened.since) < 3_600_000);
  assert.equal(opened.kind, 'child_safety');
  // what is said in a case after it was opened waits again
  await db.query(
    `insert into social.report (reporter_id, target_account_id, subject, category, case_id, counted_at)
     select $1, target_account_id, 'behaviour', 'threat', id, now() from social.moderation_case where id = $2`,
    [byItself, shared],
  );
  await db.query("update social.moderation_case set read_at = now() + interval '1 second' where id <> $1", [shared]);
  const again = await queue(mod);
  assert.equal(again.kind, 'threat');
  await closeAll();
  const none = await queue(mod);
  assert.deepEqual([none.total, none.since, none.kind], [0, null, null]);
});

test('signing out everywhere closes the line that is open in the game', async () => {
  const who = await guest();
  const game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 2, city: 'test', spawn: [0, 0.6, 0, 0] },
    identify: ticketIdentify(createPublicKey(signingKey(process.env.TICKET_PRIVATE_KEY))),
    features: [moderationFeature({ url: process.env.TEST_GAME_DATABASE_URL, everySeconds: 1000 })],
  });
  try {
    const spare = (await post('/game/ticket', who.token)).body.ticket;
    const line = await connect(game.port);
    line.hello((await post('/game/ticket', who.token)).body.ticket);
    await line.welcome();
    // the listener is there a moment after the start
    await new Promise((ok) => setTimeout(ok, 1000));
    assert.equal((await post('/auth/logout-all', who.token)).status, 204);
    await until(() => line.slow.some((m) => m.type === 'error' && m.code === 'signed-out'), 'closed');
    assert.equal((await post('/game/ticket', who.token)).status, 401);
    // a ticket taken before and kept back is no way in either
    const late = await connect(game.port);
    late.hello(spare);
    await until(() => late.slow.some((m) => m.type === 'error' && m.code === 'signed-out'), 'closed again');
  } finally {
    await game.stop();
  }
});
