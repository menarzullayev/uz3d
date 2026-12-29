// Saving against a real database and real sockets, with the process killed in the middle.

import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Flag, writeInput } from '@uz3d/core';
import type { Job } from '@uz3d/core/rules/jobs';
import { newBook, openWallet } from '@uz3d/core/rules/ledger';
import { newProgress, tashkentDay } from '@uz3d/core/rules/level';
import type { Change } from '@uz3d/core/rules/play';
import { reward } from '@uz3d/core/rules/reward';
import { BOX_TABLE, PAINT_CODES, PAINTS } from '@uz3d/core/rules/shop';
import pg from 'pg';
import { openSaves } from '../../src/save/saves.ts';
import { signTicket } from '../../src/ticket.ts';
import { connect, until } from '../client.ts';

// the features as the game server's own role, the test's own hands as the superuser
const admin = process.env.TEST_DATABASE_URL!;
const url = process.env.TEST_GAME_DATABASE_URL!;
assert.ok(admin && url, 'run through `pnpm test`, which starts the database');
const dead = 'postgres://127.0.0.1:1/uz3d';
const data = path.join(import.meta.dirname, '../../data');
mkdirSync(data, { recursive: true });
const dir = mkdtempSync(path.join(data, 'test-'));
const file = (name: string) => path.join(dir, `${name}.jsonl`);
const db = new pg.Client({ connectionString: admin });
const rows = async (sql: string, values?: unknown[]) => (await db.query(sql, values)).rows;
const children: ChildProcess[] = [];
before(() => db.connect());
after(async () => {
  for (const c of children) c.kill('SIGKILL');
  await db.end();
  rmSync(dir, { recursive: true, force: true });
});

async function account(): Promise<string> {
  const [a] = await rows('insert into iam.account (public_code) values ($1) returning id', [randomUUID().slice(0, 12)]);
  await db.query('insert into game.player (account_id) values ($1)', [a.id]);
  return a.id;
}
/** What the play rules hand over after paying. */
function paid(player: string, key: string, money = 20_000, xp = 50): Change {
  const book = newBook();
  openWallet(book, player);
  const r = reward(
    book,
    newProgress(),
    { key, player, reason: 'reward', money, xp: { code: 'sight', amount: xp } },
    Date.now(),
  );
  return { player, rows: r.rows, xp: r.xp };
}
/** Starts a helper process and waits for its first line. */
async function start(script: string, ...args: string[]) {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, script), ...args], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(child);
  const [line] = await once(child.stdout!, 'data');
  return { child, line: String(line).trim() };
}
const kill = async (child: ChildProcess) => {
  const gone = once(child, 'exit');
  child.kill('SIGKILL');
  await gone;
};

test('what the rules hand over comes back to them, once however often it is written', async () => {
  const a = await account();
  const saves = await openSaves(url, file('once'));
  const day = tashkentDay(Date.now());
  assert.deepEqual(await saves.load(a), {
    done: [],
    balance: 0,
    progress: { xp: 0, day, today: {} },
    album: { found: [], photos: [] },
    friends: [],
    items: [],
    openings: [],
  });
  const id = randomUUID();
  const job: Job = {
    ...{ id, kind: 'taxi', state: 'done', pickup: [10, 20], dropoff: [-300, 400], routeM: 612.4, fare: 15_000 },
    ...{ fragile: false, condition: 100, deadline: 0, earned: 15_000, rating: 5, tip: 3000 },
  } as Job;
  const deed = { building: 'p:1:2', owner: a, price: 1000, boughtAt: Date.now(), collectedAt: Date.now() };
  const change: Change = { ...paid(a, `taxi:${id}`), job, found: 'chorsu', photo: 'chorsu', deed };
  for (let i = 0; i < 3; i++) saves.store(change);
  assert.deepEqual(await saves.load(a), {
    done: [],
    balance: 20_000,
    progress: { xp: 50, day, today: { sight: 50 } },
    album: { found: ['chorsu'], photos: ['chorsu'] },
    friends: [],
    items: [],
    openings: [],
  });
  assert.deepEqual(await saves.deeds(), [deed]);
  // what runs in the building and its renovations are part of the deed, and each change replaces them whole
  const business = { kind: 'teahouse' as const, staff: 2, supplies: 24, till: 36_000, hours: 3, at: Date.now() };
  saves.store({ player: a, rows: [], deed: { ...deed, business, level: 2 } });
  assert.deepEqual(await saves.deeds(), [{ ...deed, business, level: 2 }]);
  saves.store({ player: a, rows: [], deed: { ...deed, business: { ...business, till: 0 }, level: 2 } });
  assert.deepEqual(await saves.deeds(), [{ ...deed, business: { ...business, till: 0 }, level: 2 }]);
  const [order] = await rows(
    'select state, fare, tip, route_m, ST_X(dropoff) as lon from game.job_order where id = $1',
    [id],
  );
  assert.deepEqual([order.state, order.fare, order.tip, order.route_m], ['done', '15000', '3000', 612]);
  assert.ok(order.lon > 69.27 && order.lon < 69.29, `dropoff in the city: ${order.lon}`);

  saves.store({ player: a, rows: [], sold: deed.building });
  assert.deepEqual(await saves.deeds(), []);

  // experience for a job says that kind has been done; experience for anything else does not
  saves.store({ player: a, rows: [], xp: { player: a, rule: 'taxi', amount: 10, key: `taxi:${randomUUID()}` } });
  assert.deepEqual(((await saves.load(a)) as { done?: string[] }).done, ['taxi']);
  await saves.close();
  assert.equal(readFileSync(file('once'), 'utf8'), '', 'nothing left to repeat');
});

test('a server killed before the database answered pays after the restart', async () => {
  const a = await account();
  const change = paid(a, `found:${a}:kill`);
  const { child } = await start('writer.ts', dead, file('killed'), JSON.stringify(change));
  await kill(child);
  const written = readFileSync(file('killed'), 'utf8');
  assert.equal((await rows('select 1 from game.player where account_id = $1 and xp > 0', [a])).length, 0);

  // nobody is taken for a newcomer while the database is away
  const away = await openSaves(dead, file('away'));
  await assert.rejects(away.load(a));
  await away.close();

  const saves = await openSaves(url, file('killed'));
  assert.equal((await saves.load(a))?.balance, 20_000);
  await saves.close();
  // killed between the commit and the clearing of the file: the same lines come again
  writeFileSync(file('killed'), written);
  const again = await openSaves(url, file('killed'));
  const got = await again.load(a);
  assert.deepEqual([got?.balance, got?.progress?.xp], [20_000, 50]);
  await again.close();
});

test('a repeat leaves alone what happened since, and a building is not taken from its owner', async () => {
  const [a, b] = [await account(), await account()];
  const building = `p:${randomUUID()}`;
  const deed = (owner: string) => ({ building, owner, price: 1000, boughtAt: Date.now(), collectedAt: Date.now() });
  const history: Change[] = [
    { ...paid(a, `buy:${building}:a`), deed: deed(a) },
    { ...paid(a, `sell:${building}:a`), sold: building },
    { ...paid(b, `buy:${building}:b`), deed: deed(b) },
  ];
  const lines = history.map((change) => JSON.stringify({ at: Date.now(), change }));
  writeFileSync(file('history'), `${[...lines, ...lines].join('\n')}\n`);
  const saves = await openSaves(url, file('history'));
  const owner = async () => (await saves.deeds()).find((d) => d.building === building)?.owner;
  assert.equal(await owner(), b);
  assert.equal(existsSync(`${file('history')}.failed`), false);

  saves.store({ ...paid(a, `buy:${building}:again`), deed: deed(a) });
  assert.equal(await owner(), b);
  assert.equal((await saves.load(a))?.balance, 40_000, 'nothing of the refused change is written');
  await saves.close();
});

test('the newest place is known at once, also while the database is away', async () => {
  const a = await account();
  const away = await openSaves(dead, file('places'));
  away.keep(a, [1, 0, 2, 0]);
  away.keep(a, [3, 0, 4, 1]);
  assert.deepEqual(await away.place(a), [3, 0, 4, 1]);
  await away.close();
});

test('what fines took today comes back, so that a restarted server keeps the day’s cap', async () => {
  const a = await account();
  const fine = (amount: number, balance: number): Change => ({
    player: a,
    rows: [{ account: a, delta: -amount, balance, reason: 'fine', key: `fine:${randomUUID()}@${a}` }],
  });
  // what was written down two days ago and reaches the database only now keeps its own day
  const then = Date.now() - 2 * 86_400_000;
  const old = [paid(a, `found:${a}:fines`, 100_000), fine(7_000, 93_000)];
  writeFileSync(file('fines'), old.map((change) => `${JSON.stringify({ at: then, change })}\n`).join(''));
  const saves = await openSaves(url, file('fines'));
  const load = async () => (await saves.load(a)) as { balance: number; fined?: { amount: number; at: number } };
  assert.deepEqual([(await load()).balance, (await load()).fined], [93_000, undefined]);
  saves.store(fine(15_000, 78_000));
  saves.store(fine(10_000, 68_000));
  const got = await load();
  assert.equal(got.fined?.amount, 25_000, 'the fine of two days ago is not today’s');
  assert.ok(Math.abs(got.fined!.at - Date.now()) < 60_000);
  await saves.close();
});

test('the day’s tasks come back as they stand, count nothing twice, and a reached mahalla stays reached', async () => {
  const [a, b] = [await account(), await account()];
  const saves = await openSaves(url, file('daily'));
  const day = tashkentDay(Date.now());
  const tasks = (done: number, paid: boolean) => [
    { slot: 0, code: 'ride', done: 1, paid: false },
    { slot: 2, code: 'mahalla-jobs', done, paid },
  ];
  const put = (player: string, done: number, paid: boolean, mahalla = '3:4', of = day) =>
    saves.store({ player, rows: [], daily: { day: of, mahalla, tasks: tasks(done, paid) } } as Change);
  const daily = async (of: string) => ((await saves.load(of)) as { daily?: unknown }).daily;
  assert.equal(await daily(a), undefined);
  put(a, 3, false);
  put(a, 3, false);
  put(a, 2, false); // an older one, written late
  put(b, 1, true);
  put(b, 1, false, '9:9'); // paid stays paid, and the day's mahalla stays the first
  put(a, 9, false, '3:4', day - 1); // yesterday's does not come back today
  // a prize for a task of one's own closes nothing of the mahalla's
  saves.store({
    player: await account(),
    rows: [],
    daily: { day, mahalla: '7:7', tasks: [{ slot: 0, code: 'ride', done: 1, paid: true }] },
  } as Change);
  assert.deepEqual(await daily(a), { day, mahalla: '3:4', tasks: tasks(3, false) });
  assert.deepEqual(await daily(b), { day, mahalla: '3:4', tasks: tasks(1, true) });
  const carried = { day, totals: { '3:4': 4, '7:7': 0 }, players: { '3:4': 2, '7:7': 1 }, closed: ['3:4'] };
  assert.deepEqual(await saves.dailyTotals(), carried);
  // the one who was paid is erased: the mahalla's task does not open again
  await db.query('delete from game.daily_task where player_id = (select id from game.player where account_id = $1)', [
    b,
  ]);
  assert.deepEqual(await saves.dailyTotals(), {
    ...carried,
    totals: { '3:4': 3, '7:7': 0 },
    players: { '3:4': 1, '7:7': 1 },
  });
  // money with the tasks is paid once, however often the change is written
  const prize = { ...paid(a, `daily:${a}`, 6_000), daily: { day, mahalla: '3:4', tasks: tasks(4, false) } } as Change;
  saves.store(prize);
  saves.store(prize);
  assert.equal((await saves.load(a))?.balance, 6_000);
  assert.deepEqual(await daily(a), { day, mahalla: '3:4', tasks: tasks(4, false) });
  await saves.close();
});

test('a half written line and an entry the database refuses do not stop the rest', async () => {
  const a = await account();
  const overdraft: Change = {
    player: a,
    rows: [{ account: a, delta: -5, balance: 0, reason: 'fine', key: `fine:${randomUUID()}@${a}` }],
  };
  writeFileSync(file('bad'), `${JSON.stringify({ at: Date.now(), change: overdraft })}\n{"at":17`);
  const saves = await openSaves(url, file('bad'));
  saves.store(paid(a, `found:${a}:after`));
  saves.store(paid('guest:nobody', 'found:guest'));
  assert.equal((await saves.load(a))?.balance, 20_000);
  assert.equal(await saves.load('guest:nobody'), undefined);
  await saves.close();
  assert.match(readFileSync(`${file('bad')}.failed`, 'utf8'), /fine:/);
});

test('the place survives a killed game server', async () => {
  const pair = generateKeyPairSync('ed25519');
  const key = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const a = await account();
  const enter = async (port: string) => {
    const c = await connect(Number(port));
    c.hello(
      signTicket(
        {
          account: a,
          player: randomUUID(),
          name: 'Aziz',
          guest: false,
          age: 'teen',
          id: randomUUID(),
          expires: Math.floor(Date.now() / 1000) + 60,
        },
        pair.privateKey,
      ),
    );
    const welcome = await c.welcome();
    assert.ok(welcome.type === 'welcome');
    return { c, spawn: welcome.spawn };
  };

  const first = await start('server.ts', url, file('server'), key);
  const one = await enter(first.line);
  assert.deepEqual(one.spawn, [0, 0, 0, 0]);
  await new Promise((r) => setTimeout(r, 500));
  const [still] = await rows('select last_position from game.player where account_id = $1', [a]);
  assert.equal(still.last_position, null, 'standing where one appeared writes nothing');
  one.c.ws.send(writeInput({ seq: 1, x: 3, y: 0.5, z: -2, yaw: 2, gas: 1, steer: 0, flags: 0 }));
  let at: { x: number; y: number } | undefined;
  for (let i = 0; i < 100 && !(at && at.y > 0.4); i++) {
    await new Promise((r) => setTimeout(r, 50));
    [at] = await rows(
      'select ST_X(last_position) as x, ST_Z(last_position) as y from game.player where account_id = $1 and last_position is not null',
      [a],
    );
  }
  // gets out of the car and walks off: it is the car that is waiting after the restart
  await new Promise((r) => setTimeout(r, 600)); // the door and the walking store need the time
  one.c.ws.send(writeInput({ seq: 2, x: 5, y: 0.5, z: -2, yaw: 1, gas: 0, steer: 0, flags: Flag.OnFoot }));
  await new Promise((r) => setTimeout(r, 500)); // more than the saving interval
  await kill(first.child);

  const second = await start('server.ts', url, file('server'), key);
  const two = await enter(second.line);
  for (const [i, want] of [3, 0.5, -2, 2].entries()) assert.ok(Math.abs(two.spawn[i] - want) < 0.02, `${two.spawn}`);
  two.c.ws.close();
  await until(() => two.c.ws.readyState === 3, 'closed');
  await kill(second.child);
});

test('friends are one pair whoever asked, come back to both, and never with a guest or across a block', async () => {
  const [a, b, c, guest] = [await account(), await account(), await account(), await account()];
  await db.query(`update iam.account set state = 'active' where id = any($1)`, [[a, b, c]]);
  const saves = await openSaves(url, file('friends'));
  const make = (player: string, friend: string) => saves.store({ player, rows: [], friend });
  const friends = async (of: string) => (await saves.load(of))!.friends!.toSorted();
  const pairs = async () =>
    (await rows('select 1 from social.friendship where requester_id = any($1)', [[a, b, c, guest]])).length;
  for (const [from, to] of [
    [a, b],
    [b, a],
    [a, c],
    [a, guest],
    [guest, b],
  ] as const)
    make(from, to);
  assert.deepEqual(await friends(a), [b, c].toSorted());
  assert.deepEqual([await friends(b), await friends(guest), await pairs()], [[a], [], 2]);
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [c, a]);
  assert.deepEqual([await friends(a), await friends(c)], [[b], []], 'a block hides them from each other');
  await db.query(`update iam.block set guest_code = 'sealed' where account_id = $1`, [c]);
  assert.deepEqual(await friends(c), [a], 'not one by the code of a visit: it would say whose code it was');
  await db.query(`update iam.block set guest_code = '' where account_id = $1`, [c]);
  make(a, c);
  assert.deepEqual(await friends(a), [b]);
  saves.store({ player: b, rows: [], unfriend: a });
  assert.deepEqual([await friends(a), await friends(b), await pairs()], [[], [], 1], 'only the hidden one is left');
  saves.store({ player: c, rows: [], unfriend: a });
  await db.query('delete from iam.block where account_id = $1', [c]);
  // a block by the code of a visit does not leave a later friendship unkept, which would tell who that guest was
  await db.query(`insert into iam.block (account_id, blocked_id, guest_code) values ($1, $2, 'sealed')`, [c, a]);
  make(a, c);
  assert.deepEqual(await friends(a), [c]);
  saves.store({ player: c, rows: [], unfriend: a });
  await db.query('delete from iam.block where account_id = $1', [c]);

  // a block being written while the friendship is saved: it is waited for, and none is made
  await db.query('begin');
  await db.query('select from iam.account where id = $1 for no key update', [c]);
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [c, b]);
  make(b, c);
  await new Promise((r) => setTimeout(r, 300));
  await db.query('commit');
  assert.deepEqual([await friends(b), await pairs()], [[], 0]);
  await saves.close();
});

test('colours and boxes are kept: a colour once, a box counted by the money it took', async () => {
  const a = await account();
  const saves = await openSaves(url, file('shop'));
  saves.store(paid(a, `found:${a}:shop`, 1_000_000));
  const spend = (reason: 'purchase' | 'loot_box', price: number, key: string) => [
    { account: a, delta: -price, balance: 0, reason, key: `${key}@${a}` },
  ];
  const bought: Change = { player: a, rows: spend('purchase', 150_000, 'paint:anor'), item: 'anor' };
  // a box carries its own time, a purchase gets the time it is stored: this one is opened after it
  const opening = { at: Date.now() + 1000, price: 150_000 };
  const box: Change = { player: a, rows: spend('loot_box', 150_000, 'box:1'), item: 'tun', opening };
  for (const c of [bought, bought, box, box]) saves.store(c);
  saves.store({ player: a, rows: spend('loot_box', 150_000, 'box:2'), item: 'tun', opening });
  const got = (await saves.load(a))!;
  assert.deepEqual(got.items, ['anor', 'tun']);
  assert.deepEqual(
    got.openings!.map((o) => o.price),
    [150_000, 150_000],
  );
  assert.ok(got.openings!.every((o) => Math.abs(o.at - Date.now()) < 60_000));
  assert.equal(got.balance, 550_000);
  const player = 'select id from game.player where account_id = $1';
  assert.deepEqual(
    await rows(`select origin from game.inventory where player_id = (${player}) order by created_at`, [a]),
    [{ origin: 'bought_coin' }, { origin: 'loot_box' }],
  );
  assert.equal((await rows(`select 1 from game.inventory_log where player_id = (${player})`, [a])).length, 2);
  await saves.close();
});

test('a box opening is written with what it was drawn from, once, under the published odds of its table', async () => {
  const [a, b] = [await account(), await account()];
  await db.query(`update iam.account set state = 'active' where id = any($1)`, [[a, b]]);
  const saves = await openSaves(url, file('boxes'));
  assert.equal(saves.keepsOpenings, true);
  const open = (player: string, code: 'anor' | 'tun', opening: object) => {
    const key = `box:${player}:${randomUUID()}`;
    const rows = [
      { account: player, delta: 1000, balance: 1000, reason: 'reward' as const, key: `${key}:start` },
      { account: player, delta: -150, balance: 850, reason: 'loot_box' as const, key },
    ];
    const change = { player, rows, item: code, opening: { at: Date.now(), price: 150, ...opening } };
    saves.store(change);
    return change;
  };
  const drawn = { table: BOX_TABLE, roll: 0.25, pool: ['anor', 'tun'], code: 'anor' };
  const first = open(a, 'anor', drawn);
  saves.store(first);
  open(b, 'tun', { ...drawn, roll: 0.99999999999, code: 'tun' });
  const got = (await saves.load(a))!.openings!;
  assert.deepEqual(got, [{ at: first.opening.at, price: 150, ...drawn }]);
  assert.equal((await saves.load(b))!.openings![0].price, 150);
  const [odds] = await rows(
    `select count(distinct v.id)::int as versions, sum(d.probability)::text as total, bool_and(v.published_at is not null) as out
     from game.loot_box_version v join game.loot_drop d on d.box_version_id = v.id where v.table_hash = $1`,
    [BOX_TABLE],
  );
  assert.deepEqual(odds, { versions: 1, total: '1.00000000', out: true });
  // the whole table as the rules have it, in the weights a box is drawn by
  const table = await rows(
    `select substr(i.code, 7) as code, d.weight, d.probability::float8 as p from game.loot_drop d
     join game.item i on i.id = d.item_id join game.loot_box_version v on v.id = d.box_version_id where v.table_hash = $1`,
    [BOX_TABLE],
  );
  const all = PAINT_CODES.reduce((sum, c) => sum + PAINTS[c].weight, 0);
  assert.deepEqual(
    table.map((r) => `${r.code}:${r.weight}`).sort(),
    PAINT_CODES.map((c) => `${c}:${PAINTS[c].weight}`).sort(),
  );
  for (const r of table) assert.ok(Math.abs(r.p - r.weight / all) < 1e-7, `${r.code} ${r.p}`);
  // two paid for in one millisecond are two, not four
  open(a, 'tun', { ...drawn, code: 'tun', at: first.opening.at });
  assert.deepEqual(
    (await saves.load(a))!.openings!.map((o) => o.price),
    [150, 150],
  );
  // as the rules of before hand it over, without the draw, or by a table nobody wrote: the money and the colour are kept,
  // no opening is made up
  open(a, 'tun', {});
  open(a, 'tun', { ...drawn, table: 'aaaa0001', code: 'tun' });
  const after = (await saves.load(a))!;
  assert.deepEqual([after.items!.toSorted(), after.openings!.length], [['anor', 'tun'], 4]);
  const [written] = await rows(
    `select count(*)::int as n, (select count(*)::int from game.loot_box_version where table_hash = 'aaaa0001') as made
     from game.loot_opening o join game.player p on p.id = o.player_id where p.account_id = $1`,
    [a],
  );
  assert.deepEqual(written, { n: 2, made: 0 });
  await saves.close();
});

test('a box counts for the month by the time it was drawn; other weights under the same name stop the sale', async () => {
  const a = await account();
  const saves = await openSaves(url, file('month'));
  const day = 86_400_000;
  const drawnAt = [33, 31, 0].map((ago) => Date.now() - ago * day - 1000);
  for (const at of drawnAt)
    saves.store({
      player: a,
      rows: [
        { account: a, delta: 150, balance: 150, reason: 'reward', key: `k${at}:in` },
        { account: a, delta: -150, balance: 0, reason: 'loot_box', key: `k${at}` },
      ],
      item: 'anor',
      opening: { at, price: 150 },
    });
  assert.deepEqual(
    (await saves.load(a))!.openings!.map((o) => o.at),
    drawnAt.slice(1),
  );
  await saves.close();

  // Today's table differs under the same name. Changed in this process only: other test files sell from the database.
  const anor = PAINTS.anor as { weight: number };
  anor.weight += 1;
  try {
    const other = await openSaves(url, file('skewed'));
    assert.equal(other.keepsOpenings, false);
    await other.close();

    // the database cannot be reached at the start: the table is compared before the rules are made
    const to = new URL(url);
    let up = false;
    const way = net.createServer((near) => {
      if (!up) return void near.destroy();
      const far = net.connect(Number(to.port), to.hostname);
      near.on('error', () => far.destroy());
      far.on('error', () => near.destroy());
      near.pipe(far).pipe(near);
    });
    await new Promise<void>((ok) => way.listen(0, '127.0.0.1', ok));
    const through = new URL(url);
    through.port = String((way.address() as net.AddressInfo).port);
    const late = await openSaves(through.href, file('late'));
    await assert.rejects(late.deeds());
    up = true;
    await late.deeds();
    assert.equal(late.keepsOpenings, false);
    await late.close();
    way.close();
  } finally {
    anor.weight -= 1;
  }
});

test('what the server of before left, during a deploy and before weights, is shown and then put right', async () => {
  const [a, b] = [await account(), await account()];
  const saves = await openSaves(url, file('before'));
  const at = Date.now() - 5000;
  for (const player of [a, b])
    saves.store({
      player,
      rows: [
        { account: player, delta: 150, balance: 150, reason: 'reward', key: `${player}:in` },
        { account: player, delta: -150, balance: 0, reason: 'loot_box', key: `${player}:box` },
      ],
      item: 'anor',
      opening: { at, price: 150 },
    });
  // a colour won, not paid for
  saves.store({ player: a, rows: [], item: 'tun' });
  await saves.load(a);
  const of = 'select id from game.player where account_id = $1';
  assert.deepEqual(
    (await rows(`select origin from game.inventory where player_id = (${of}) order by created_at`, [a])).map(
      (r) => r.origin,
    ),
    ['loot_box', 'earned'],
  );
  // the opening as written before 0012: no payment named
  await db.query(
    `insert into game.loot_opening (player_id, box_version_id, drop_id, roll, pool, created_at)
     select (${of}), v.id, d.id, 0.25, '{anor}', to_timestamp($3::bigint / 1000.0)
     from game.loot_box_version v join game.loot_drop d on d.box_version_id = v.id join game.item i on i.id = d.item_id
     where v.table_hash = $2 and i.code = 'paint:anor'`,
    [a, BOX_TABLE, at],
  );
  const shown = async (from: Awaited<ReturnType<typeof openSaves>>) =>
    (await from.load(a))!.openings!.map((o) => [o.price, o.roll]);
  assert.deepEqual(await shown(saves), [[150, 0.25]], 'found by its time');
  await saves.close();

  // and a table recorded before weights were kept
  const before = new pg.Client({ connectionString: admin });
  await before.connect();
  await before.query('set session_replication_role = replica');
  await before.query(
    `update game.loot_drop set weight = null where box_version_id in
       (select id from game.loot_box_version where table_hash = $1)`,
    [BOX_TABLE],
  );
  await before.end();
  const next = await openSaves(url, file('after'));
  assert.equal(next.keepsOpenings, true);
  assert.deepEqual(await shown(next), [[150, 0.25]]);
  const [tied] = await rows(
    `select count(*)::int as n from game.loot_opening where player_id = (${of}) and wallet_entry_id is not null`,
    [a],
  );
  const [bare] = await rows(
    `select count(*)::int as n from game.loot_drop d join game.loot_box_version v on v.id = d.box_version_id
     where v.table_hash = $1 and d.weight is null`,
    [BOX_TABLE],
  );
  assert.deepEqual([tied.n, bare.n], [1, 0]);
  await next.close();

  // nothing else is written later, and nobody else's payment is taken
  const refused = (what: string, code: string, values: unknown[] = []) =>
    assert.rejects(db.query(what, values), { code }, what);
  const mine = `player_id = (select id from game.player where account_id = '${a}')`;
  await refused(`update game.loot_opening set roll = 0.5 where ${mine}`, '23000');
  await refused(`update game.loot_opening set wallet_entry_id = null where ${mine}`, '23000');
  await refused(
    `insert into game.loot_opening (player_id, box_version_id, drop_id, roll, wallet_entry_id)
     select o.player_id, o.box_version_id, o.drop_id, 0.1, e.id from game.loot_opening o, game.wallet_entry e
     where o.${mine} and e.idempotency_key = $1`,
    '23514',
    [`${b}:box`],
  );
  await refused(
    `update game.loot_drop set weight = weight + 1 where box_version_id in
       (select id from game.loot_box_version where table_hash = $1)`,
    '23000',
    [BOX_TABLE],
  );
});
