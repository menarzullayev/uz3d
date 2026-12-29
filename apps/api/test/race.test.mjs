// The ranking of a race track and its ghosts, as the account service shows, hands out and erases them.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createApp } from '../dist/app.js';
import { Privacy } from '../dist/privacy.js';

process.env.DATABASE_URL = process.env.TEST_API_DATABASE_URL;
assert.ok(process.env.DATABASE_URL, 'run through `pnpm test`, which starts the database');
process.env.API_GUEST_LIMIT = '1000';

let app;
let url;
let track;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;

before(async () => {
  await db.connect();
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  [{ id: track }] = await rows(
    `insert into game.race_track (code, name, kind, path, length_m)
     values ('loop', '{"uz":"loop"}', 'sprint', st_geomfromtext('LINESTRING Z (69.2 41.3 0, 69.3 41.3 0)', 4326), 80)
     returning id`,
  );
});
after(async () => {
  await app.close();
  await db.end();
});

const call = async (method, route, token, body) => {
  const r = await fetch(url + route, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => undefined) };
};
const get = (route, who) => call('GET', route, who?.token);

async function player(birthDate, { signedIn = false, ms, week } = {}) {
  const { token } = (await call('POST', '/auth/guest')).body;
  await call('POST', '/me/age', token, { birthDate });
  const [{ account_id: account }] = await rows('select account_id from iam.session where id = $1', [
    token.split('.')[0],
  ]);
  if (signedIn)
    await db.query("insert into iam.identity (account_id, provider, subject) values ($1, 'google', $2)", [
      account,
      randomUUID(),
    ]);
  const keep = (period, time) =>
    db.query(
      `insert into game.best_time (track_id, player_id, period, time_ms, ghost)
       select $1, id, $3, $4, $5 from game.player where account_id = $2`,
      [track, account, period, time, `ghost of ${time}`],
    );
  if (ms) await keep('all', ms);
  if (week) {
    const [{ w }] = await rows(
      `select 'w:' || to_char(date_trunc('week', now() at time zone 'Asia/Tashkent'), 'YYYY-MM-DD') w`,
    );
    await keep(w, week);
  }
  return { token, account, keep };
}
const count = async (account) =>
  (
    await rows(
      'select count(*)::int n from game.best_time b join game.player p on p.id = b.player_id where p.account_id = $1',
      [account],
    )
  )[0].n;

test('names of grown-ups who signed in alone, nobody under a ban, ghosts, export and erasure', async () => {
  const grown = await player('1990-01-01', { signedIn: true, ms: 62_000, week: 63_000 });
  const teen = await player(`${new Date().getFullYear() - 14}-01-01`, { signedIn: true, ms: 61_000 });
  const guest = await player('1990-01-01', { ms: 64_000 });
  const cheat = await player('1990-01-01', { signedIn: true, ms: 10_000 });
  await db.query(
    `insert into social.sanction (account_id, kind, reason, active)
     values ($1, 'permanent_ban', '{"uz":"cheating"}', tstzrange(now() - interval '1 hour', null))`,
    [cheat.account],
  );
  const [{ name }] = await rows('select display_name name from iam.profile where account_id = $1', [grown.account]);

  const top = await get('/race/loop/top', guest);
  // a teenager or a guest is in nobody's list: an exact time would be enough to know them again
  assert.deepEqual(top.body, { list: [{ name, ms: 62_000 }], me: { place: 2, ms: 64_000 } });
  assert.deepEqual((await get('/race/loop/top', teen)).body, {
    list: [{ name, ms: 62_000 }],
    me: { place: 1, ms: 61_000 },
  });
  assert.deepEqual((await get('/race/loop/top?period=week', guest)).body, { list: [{ name, ms: 63_000 }] });
  assert.deepEqual((await get('/race/none/top', guest)).body, { list: [] });

  assert.deepEqual((await get('/race/loop/ghost', guest)).body, { ms: 62_000, hz: 5, data: 'ghost of 62000' });
  assert.deepEqual((await get('/race/loop/ghost?who=me', guest)).body, { ms: 64_000, hz: 5, data: 'ghost of 64000' });
  assert.deepEqual((await get('/race/loop/ghost?who=me', grown)).body, { ms: 62_000, hz: 5, data: 'ghost of 62000' });
  assert.equal((await get('/race/none/ghost', guest)).status, 404);
  assert.equal((await get('/race/%00/top', guest)).status, 400);
  // a mute is no ban: the ranking stays; a block hides each from the other
  const sanction = (kind) =>
    db.query(
      `insert into social.sanction (account_id, kind, reason, active)
       values ($1, $2, '{"uz":"x"}', tstzrange(now() - interval '1 hour', null))`,
      [grown.account, kind],
    );
  await sanction('text_mute');
  assert.equal((await get('/race/loop/top', guest)).body.list.length, 1);
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [grown.account, guest.account]);
  assert.deepEqual((await get('/race/loop/top', guest)).body, { list: [], me: { place: 1, ms: 64_000 } });
  assert.equal((await get('/race/loop/ghost', guest)).status, 404);
  assert.equal((await get('/race/loop/top?period=year', guest)).status, 400);
  assert.equal((await get(`/race/${'x'.repeat(41)}/top`, guest)).status, 400);
  assert.equal((await get('/race/loop/top')).status, 401);
  assert.equal((await get('/race/loop/ghost')).status, 401);

  const data = (await get('/me/export', grown)).body;
  assert.deepEqual(
    data.raceTimes.map((t) => [t.track, t.ms, t.path]).sort((a, b) => a[1] - b[1]),
    [
      ['loop', 62_000, 'ghost of 62000'],
      ['loop', 63_000, 'ghost of 63000'],
    ],
  );

  // a week that is over is cleared, this one and all time stay
  await grown.keep('w:2020-01-06', 50_000);
  // a removal that is due, and a guest who never played but raced once
  const confirm = (await get('/me', teen)).body.code;
  assert.equal((await call('POST', '/me/delete', teen.token, { confirm })).status, 200);
  await db.query("update iam.data_request set due_at = now() where account_id = $1 and kind = 'delete'", [
    teen.account,
  ]);
  await db.query(
    "update iam.account set created_at = now() - interval '2 years', last_seen_at = now() - interval '2 years' where id = $1",
    [guest.account],
  );
  await app.get(Privacy).sweep();
  assert.equal(await count(grown.account), 2);
  assert.equal(await count(teen.account), 0);
  assert.equal(await count(guest.account), 0);
  assert.equal((await rows('select 1 from iam.account where id = $1', [guest.account])).length, 0);
});

test('the race of the week: its track and end, last week’s fastest, and the badge in the data and gone with it', async () => {
  const grown = await player('1990-01-01', { signedIn: true });
  const teen = await player(`${new Date().getFullYear() - 14}-01-01`, { signedIn: true });
  assert.deepEqual((await get('/race/week', teen)).body, {});
  const monday = (ago) => `(date_trunc('week', now() at time zone 'Asia/Tashkent')::date - ${7 * ago})`;
  await db.query(
    `insert into game.week_race (week, track_id) values (${monday(0)}, $1), (${monday(1)}, $1), (${monday(2)}, $1)`,
    [track],
  );
  const period = async (ago) => (await rows(`select 'w:' || to_char(${monday(ago)}, 'YYYY-MM-DD') w`))[0].w;
  // an adult who signed in today: faster, and not yet of the level a prize asks for
  const newcomer = await player('1990-01-01', { signedIn: true });
  await db.query('update game.player set level = 3 where account_id = any($1)', [[grown.account, teen.account]]);
  for (const ago of [1, 2]) await grown.keep(await period(ago), 70_000);
  await teen.keep(await period(1), 60_000);
  await newcomer.keep(await period(1), 65_000);
  const [{ name }] = await rows('select display_name name from iam.profile where account_id = $1', [grown.account]);

  const { body } = await get('/race/week', teen);
  assert.deepEqual(body.last, { track: 'loop', list: [{ name, ms: 70_000 }] });
  assert.equal(body.track, 'loop');
  assert.equal(body.prizes.length, 10);
  // Monday 00:00 in Tashkent, the next one
  const ends = new Date(body.ends + 5 * 3_600_000);
  assert.deepEqual([ends.getUTCDay(), ends.getUTCHours(), ends.getUTCMinutes()], [1, 0, 0]);
  assert.ok(body.ends > Date.now() && body.ends <= Date.now() + 7 * 86_400_000);
  assert.equal((await get('/race/week')).status, 401);

  await db.query(`select game.pay_week_race(${monday(2)})`);
  const badges = async () => (await get('/me/export', grown)).body.achievements.map((a) => a.code);
  assert.deepEqual(await badges(), ['week-race']);
  // last week is still shown, and a week nobody has paid yet waits: the clean-up leaves both, and takes the rest
  await db.query(`insert into game.week_race (week, track_id) values ('2020-01-13', $1)`, [track]);
  await grown.keep('w:2020-01-13', 71_000);
  await grown.keep('w:2020-01-20', 72_000);
  await app.get(Privacy).sweep();
  // the week before last is paid and goes too
  assert.equal(await count(grown.account), 2);

  const confirm = (await get('/me', grown)).body.code;
  assert.equal((await call('POST', '/me/delete', grown.token, { confirm })).status, 200);
  await db.query("update iam.data_request set due_at = now() where account_id = $1 and kind = 'delete'", [
    grown.account,
  ]);
  await app.get(Privacy).sweep();
  const [{ n }] = await rows(
    'select count(*)::int n from game.player_achievement b join game.player p on p.id = b.player_id where p.account_id = $1',
    [grown.account],
  );
  assert.equal(n, 0);
});
