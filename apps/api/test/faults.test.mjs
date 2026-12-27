// Faults from players' devices: what is kept, what is masked, how much may come and when it goes. Against the real
// database.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { QUERY as DAY, format as formatDay } from '../../../deploy/daily.mjs';
import { format, formatReports, QUERY, REPORTS } from '../../../deploy/faults.mjs';
import { createReporter } from '../../web/src/faults.ts';
import { createApp } from '../dist/app.js';
import { Privacy } from '../dist/privacy.js';

assert.ok(process.env.TEST_DATABASE_URL, 'run through `pnpm test`, which starts the database');
Object.assign(process.env, {
  DATABASE_URL: process.env.TEST_API_DATABASE_URL,
  TICKET_PRIVATE_KEY: generateKeyPairSync('ed25519')
    .privateKey.export({ format: 'der', type: 'pkcs8' })
    .toString('base64'),
  API_FAULT_LIMIT: '12',
});

let app;
let url;
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
const rows = async (sql, values) => (await db.query(sql, values)).rows;
before(async () => {
  await db.connect();
  app = await createApp({});
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
});
after(async () => {
  await app.close();
  await db.end();
});

// the test runs on this machine, whose word about the caller's address the server takes
const post = async (path, body, from) =>
  (
    await fetch(`${url}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(from && { 'x-forwarded-for': from }) },
      body: JSON.stringify(body),
    })
  ).status;
const facts = { release: 'r1', city: 'tas-261225-15', tier: 'low', device: 'phone Android Chrome 141' };
const frame = (build, column = 234) =>
  `    at f (https://play.example:81/code/index-${build}.js:1:${column})\n    at g (x.js:1:2)`;
const fault = (message, more) =>
  post('faults', { ...facts, message, stack: `TypeError\n${frame('Ab12Cd34')}`, steps: ['boot'], ...more });

test('a fault is kept without what could name a person or open a door', async () => {
  const status = await fault(
    'load https://play.example/api/me?session=s3cr3t failed for ali@example.com, +998 90 123 45 67, key Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA',
    { stack: `TypeError\n${frame('Ab12Cd34', 1234567)}`, steps: ['boot', 'ali@example.com'] },
  );
  assert.equal(status, 204);
  const [kept] = await rows(
    'select e.message, s.stack, s.device, s.context from ops.client_error e join ops.client_error_sample s on s.error_id = e.id',
  );
  assert.equal(kept.message, 'load https://play.example/api/me failed for <email>, <number>, key <token>');
  assert.match(kept.stack, /index-Ab12Cd34\.js:1:1234567/, 'the place in the code stays readable');
  assert.equal(kept.device, facts.device);
  assert.deepEqual(kept.context, { release: 'r1', city: facts.city, tier: 'low', steps: ['boot', '<email>'] });
});

test('one fault from many builds is one row, with only the newest few devices', async () => {
  for (let n = 1; n <= 5; n++)
    await fault('Error: the same', { release: `b${n}`, stack: `Error\n${frame(`Build00${n}`, n)}` });
  const all = await rows(`select id, occurrences, first_release, last_release from ops.client_error
    where message = 'Error: the same'`);
  assert.deepEqual(
    all.map((r) => [Number(r.occurrences), r.first_release, r.last_release]),
    [[5, 'b1', 'b5']],
  );
  const samples = await rows('select context from ops.client_error_sample where error_id = $1 order by id', [
    all[0].id,
  ]);
  assert.deepEqual(
    samples.map((s) => s.context.release),
    ['b3', 'b4', 'b5'],
  );
});

test("the page's own report is taken as it is sent", async () => {
  const sent = [];
  const reporter = createReporter(
    (path, body) => sent.push(post(path, body)),
    () => facts,
  );
  reporter.step('map-open');
  reporter.fault(new RangeError('from the page'));
  assert.deepEqual(await Promise.all(sent), [204]);
  assert.equal((await rows(`select 1 from ops.client_error where message = 'RangeError: from the page'`)).length, 1);
});

test('the list the test server is read with', async () => {
  const [{ faults }] = await rows(QUERY);
  assert.equal(faults[0].message, 'Error: the same', 'the most frequent first');
  assert.equal(Number(faults[0].occurrences), 5);
  assert.equal(faults[0].last_release, 'b5');
  assert.match(
    format(faults, () => undefined),
    /^1\. 5 x {2}Error: the same$/m,
  );
});

test("a tester's report is kept with its picture and read with its facts", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]).toString('base64');
  const sent = [];
  const reporter = createReporter(
    (path, body) => sent.push(post(path, body)),
    () => facts,
  );
  reporter.step('menu');
  reporter.report('"Xarita" tugmasi ishlamadi, +998 90 123 45 67', 1, `data:image/jpeg;base64,${jpeg}`);
  assert.deepEqual(await Promise.all(sent), [204]);
  const [{ coalesce }] = await rows(REPORTS);
  const saved = [];
  const said = formatReports(coalesce, (name, bytes) => {
    saved.push(bytes.toString('base64'));
    return name;
  });
  assert.match(said, /^1\. BLOCKS .* "Xarita" tugmasi ishlamadi, <number>$/m);
  assert.match(said, /steps: menu$/m);
  assert.deepEqual(saved, [jpeg]);
  const report = { ...facts, steps: [], text: 'x', level: 2 };
  assert.equal(await post('faults/report', { ...report, picture: 'AAAA' }), 400, 'not a JPEG');
  assert.equal(await post('faults/report', { ...report, picture: `/9j/${'A'.repeat(200_000)}` }), 400, 'too large');
  assert.equal(await post('faults/report', { ...report, level: 4 }), 400);
  assert.equal(await post('faults/report', { ...report, picture: '/9j/4AAQ' }), 400, 'cut off');
  assert.equal(await post('faults/report', { ...report, text: '   ' }), 400);
});

test('what is not a report is refused', async () => {
  assert.equal(await fault('x', { account: 'somebody' }), 400);
  assert.equal(await fault('x'.repeat(301)), 400);
  assert.equal(await fault('x', { device: '<script>' }), 400);
  assert.equal(await post('faults/frames', { ...facts, fps50: 60, fps5: 30, loadMs: 1 }), 400, 'no city there');
});

test('frames are kept with the kind of device and the build', async () => {
  const { city: _, ...small } = facts;
  assert.equal(await post('faults/frames', { ...small, fps50: 59.9, fps5: 24.5, loadMs: 8123 }), 204);
  const [row] = await rows('select quality_code, fps_p50, fps_p5, load_ms, device, release from ops.perf_sample');
  assert.deepEqual(row, {
    quality_code: 'low',
    fps_p50: '59.9',
    fps_p5: '24.5',
    load_ms: 8123,
    device: facts.device,
    release: 'r1',
  });
});

test('a full table makes room for a new fault by dropping the least met', async () => {
  await db.query(`insert into ops.client_error (fingerprint, message, last_seen_at)
    select 'full' || n, 'filler', now() from generate_series(1, 2000) n`);
  assert.equal(await fault('Error: one too many'), 204);
  assert.equal(await fault('Error: the same', { stack: `Error\n${frame('Build006')}` }), 204);
  assert.equal((await rows(`select 1 from ops.client_error where message = 'Error: one too many'`)).length, 1);
  assert.equal((await rows('select 1 from ops.client_error')).length, 2000);
  const [{ occurrences }] = await rows(`select occurrences from ops.client_error where message = 'Error: the same'`);
  assert.equal(Number(occurrences), 6);
  await db.query(`delete from ops.client_error where message = 'filler'`);
  await db.query(`delete from ops.client_error_sample s using ops.client_error e
    where e.id = s.error_id and e.message = 'Error: one too many'`);
  await db.query(`delete from ops.client_error where message = 'Error: one too many'`);
});

test('after 30 days faults and frame rates are gone, newer ones stay', async () => {
  await db.query(`update ops.client_error_sample s set created_at = now() - interval '31 days'
    from ops.client_error e where e.id = s.error_id and e.message = 'Error: the same'`);
  await db.query(
    `update ops.client_error set last_seen_at = now() - interval '31 days' where message = 'Error: the same'`,
  );
  await db.query(`insert into ops.perf_sample (session_hash, at) values ('old', now() - interval '31 days')`);
  await db.query(`update ops.support_ticket set created_at = now() - interval '91 days'`);
  await app.get(Privacy).sweep();
  assert.deepEqual(
    (await rows('select message from ops.client_error')).map((r) => r.message.split(':')[0]).sort(),
    ['RangeError', 'load https'].sort(),
  );
  assert.equal((await rows('select 1 from ops.client_error_sample')).length, 2);
  assert.equal((await rows('select 1 from ops.perf_sample')).length, 1);
  assert.equal((await rows('select 1 from ops.support_message union all select 1 from ops.support_ticket')).length, 0);
});

test('one /48 cannot use up the hour, whatever its addresses', async () => {
  const { city: _, ...small } = facts;
  const frames = { ...small, fps50: 60, fps5: 30, loadMs: 1 };
  const statuses = [];
  for (let n = 1; n <= 201; n++) statuses.push(await post('faults/frames', frames, `2001:db8:7:${n}::1`));
  assert.equal(statuses.filter((s) => s === 204).length, 200);
  assert.equal(statuses.at(-1), 429);
  assert.equal(await post('faults/frames', frames, '2001:db8:8::1'), 204, 'another /48 is not shut out');
});

test('reports are far fewer: six from an address, then no more', async () => {
  const report = { ...facts, steps: [], text: 'again', level: 3 };
  const statuses = [];
  for (let n = 0; n < 7; n++) statuses.push(await post('faults/report', report, '203.0.113.9'));
  assert.deepEqual(statuses, [204, 204, 204, 204, 204, 204, 429]);
  await db.query('delete from ops.support_message');
  await db.query('delete from ops.support_ticket');
});

test('the daily figures follow a newcomer through the first ten minutes', async () => {
  // one who took a job and found a place in time, one who finished nothing until much later, one only just come
  const player = async (code, minutesAgo) => {
    const [{ id }] = await rows(
      `insert into iam.account (public_code, created_at) values ($1, now() - make_interval(mins => $2)) returning id`,
      [code, minutesAgo],
    );
    return (await rows('insert into game.player (account_id) values ($1) returning id', [id]))[0].id;
  };
  // the files before this one leave their accounts in the database: only what these three add is counted
  const [{ daily: before }] = await rows(DAY);
  const quick = await player('DAY00001', 60);
  const slow = await player('DAY00002', 60);
  await player('DAY00003', 1);
  await db.query(
    `insert into game.player_place (player_id, code, found_at) values ($1, 'amir-temur', now() - interval '55 minutes'),
      ($2, 'amir-temur', now() - interval '20 minutes')`,
    [quick, slow],
  );
  const [{ daily }] = await rows(DAY);
  const added = (part, name) => daily[part][name] - before[part][name];
  assert.equal(added('newcomers', 'came'), 2, 'the one of a minute ago has not had ten minutes');
  assert.equal(added('newcomers', 'found'), 1);
  assert.equal(added('players', 'new'), 3);
  const { came, found } = daily.newcomers;
  assert.match(formatDay(daily), new RegExp(`found a place: ${found} \\(${Math.round((100 * found) / came)} %\\)`));
});

test('an address may send only so much', async () => {
  const statuses = [];
  for (let n = 0; n < 6; n++) statuses.push(await fault('Error: again and again'));
  assert.ok(statuses.includes(429), `${statuses}`);
  assert.equal(statuses.at(-1), 429);
});

test('another site cannot write faults through its visitors', async () => {
  const r = await fetch(`${url}/faults`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://example.org' },
    body: JSON.stringify({ ...facts, message: 'x', stack: 'TypeError', steps: ['boot'] }),
  });
  assert.equal(r.status, 403);
});
