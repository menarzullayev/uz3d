// A bot plays every loop from an empty account through a real server, socket and database, and no money appears or
// disappears on the way. The town is a stand-in. The city's time stands still while the bot takes a step: the drives
// take seconds, and a busy machine cannot make the bot drive in jerks.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, mock, test } from 'node:test';
import { writeInput } from '@uz3d/core';
import { PLACES } from '@uz3d/core/rules/explore';
import type { JobKind } from '@uz3d/core/rules/jobs';
import { newBook, openWallet } from '@uz3d/core/rules/ledger';
import { newProgress } from '@uz3d/core/rules/level';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import { reward } from '@uz3d/core/rules/reward';
import { BOX, PAINTS } from '@uz3d/core/rules/shop';
import pg from 'pg';
import { ticketIdentify } from '../../src/identify.ts';
import play from '../../src/play/index.ts';
import { saveFeature } from '../../src/save/index.ts';
import { openSaves } from '../../src/save/saves.ts';
import { startServer } from '../../src/server.ts';
import { checkingKey, signTicket, TICKET_SECONDS } from '../../src/ticket.ts';
import { connect } from '../client.ts';

const url = process.env.TEST_DATABASE_URL!;
assert.ok(url, 'run through `pnpm test`, which starts the database');

/** How much of the city's time one step of the bot takes, ms. A step costs about one tick of real time. */
const STEP = 1000;
/** The city's time that the bot's steps have passed, and days skipped on top (rent is paid by the day), ms. */
let passed = 0;
let ahead = 0;
const real = Date.now.bind(Date);
const [born, bornPerf] = [real(), performance.now()];
mock.method(Date, 'now', () => born + passed + ahead);
mock.method(performance, 'now', () => bornPerf + passed);
/** Between steps, while the bot stands, the city's time runs as usual: the server's loop keeps its pace in it. */
let stepping = false;
setInterval(() => {
  if (!stepping) passed += 50;
}, 50).unref();
/** The test helper of the same name reads the city's time, which stands still during a step. */
async function until<T>(f: () => T | undefined | false, what: string): Promise<T> {
  for (const end = real() + 20_000; real() < end; ) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 1));
  }
  throw new Error(`waited too long: ${what}`);
}

/** The whole city, as the server runs it, in miniature: 1 x 1 km of streets every 100 m. */
const along = Array.from({ length: 11 }, (_, k) => (k - 5) * 100);
const roads = along.flatMap((i) =>
  [along.flatMap((v) => [v, i]), along.flatMap((v) => [i, v])].map((line) => ({ drive: true, lanes: [1, 1], line })),
);
/** One small house, well outside the 4 x 4 km of the old prototype, across a tile border (tile 9 starts at x 2304). */
const house = [-4, 110, 6, 110, 6, 120, -4, 120];
const dir = mkdtempSync(path.join(tmpdir(), 'uz3d-loop-'));
mkdirSync(path.join(dir, 'city', 'test-1', 'logic'), { recursive: true });
const write = (file: string, what: unknown) => writeFileSync(path.join(dir, file), JSON.stringify(what));
write('roads.json', { roads, turns: [], signals: [] });
write('city/manifest.json', {
  format: 1,
  version: 'test-1',
  created: '2027-01-01T00:00:00Z',
  sources: [],
  layers: {},
  logic: ['0/9_0'],
});
write('city/test-1/logic/9_0.json', { buildings: [{ id: 'w1', outline: house, height: 9, base: 0 }] });
process.env.UZ3D_ASSETS = dir;
process.env.GAME_CITY = 'whole';
process.env.GAME_ROADS = path.join(dir, 'roads.json');

const db = new pg.Client({ connectionString: url });
const rows = async (sql: string, values?: unknown[]) => (await db.query(sql, values)).rows;
before(() => db.connect());
after(async () => {
  await db.end();
  rmSync(dir, { recursive: true, force: true });
});

const SEED = 500_000_000;

test('every loop, from the first place to a sold building, with every soum accounted for', {
  timeout: 240_000,
}, async (t) => {
  const [{ id: account }] = await rows('insert into iam.account (public_code) values ($1) returning id', [
    randomUUID().slice(0, 12),
  ]);
  await db.query('insert into game.player (account_id) values ($1)', [account]);
  // What a building costs is more than a test can earn: it is paid in first, through the ledger like any reward.
  const book = newBook();
  openWallet(book, account);
  const gift = reward(
    book,
    newProgress(),
    { key: `seed:${account}`, player: account, reason: 'reward', money: SEED, xp: { code: 'sight', amount: 1 } },
    Date.now(),
  );
  const seeding = await openSaves(url, path.join(dir, 'seed.jsonl'));
  seeding.store({ player: account, rows: gift.rows, xp: gift.xp });
  await seeding.close();

  const pair = generateKeyPairSync('ed25519');
  const key = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  let ticks = 0;
  /** What the bot looks at as a tick of the rules begins. */
  let look = () => {};
  const counted = (f: typeof play): typeof play => ({
    ...f,
    tick(dt) {
      ticks++;
      look();
      f.tick!(dt);
    },
  });
  const start = (rules: typeof play) =>
    startServer({
      host: '127.0.0.1',
      port: 0,
      maxPlayers: 5,
      city: 't',
      // Away from every place: one found on arrival would pay before the first balance is read.
      spawn: [-500, 0.6, -500, 0],
      identify: ticketIdentify(checkingKey(key)),
      features: [saveFeature({ url, file: path.join(dir, 'journal.jsonl') }), counted(rules)],
    });
  let server = await start(play);
  t.after(() => server.stop());
  /** Every connection the bot has had: what the server said about money, on any of them, has to add up. */
  const connections: { all(type: 'money'): Extract<PlayEvent, { type: 'money' }>[] }[] = [];
  const money = () => connections.flatMap((b) => b.all('money'));

  async function enter() {
    const c = await connect(server.port);
    const expires = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
    const who = { account, player: randomUUID(), name: 'Bot', guest: false, age: 'adult' as const };
    c.hello(signTicket({ ...who, id: randomUUID(), expires }, pair.privateKey));
    const welcome = await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome');
    assert.ok(welcome.type === 'welcome');
    const body = () => server.world.bodies.get(welcome.id)!;
    const [x, y, z, yaw] = welcome.spawn;
    const car = { x, z, yaw };
    let seq = 0;
    const events = () => c.slow.flatMap((m) => (m.type === 'play' ? m.events : []));
    const all = <T extends PlayEvent['type']>(type: T, from = 0) =>
      events()
        .slice(from)
        .filter((e): e is Extract<PlayEvent, { type: T }> => e.type === type);
    let spoke = 0;
    /** The server hears ten commands a second of its own and drops the rest without a word: two ticks for each. */
    const say = async (cmd: PlayCommand) => {
      await until(() => ticks >= spoke + 2, 'a turn to speak');
      spoke = ticks;
      c.say({ type: 'play', cmd });
    };
    /** The first event of a kind after `from`. */
    const next = <T extends PlayEvent['type']>(type: T, from: number) =>
      until(() => all(type, from)[0], type).catch((e: Error) => {
        const heard = JSON.stringify(events().slice(from).slice(-4));
        const seen = `${Math.round(body().x)},${Math.round(body().z)} after ${body().refused} refused moves`;
        throw new Error(`${e.message}, at ${Math.round(car.x)},${Math.round(car.z)} (server: ${seen}), heard ${heard}`);
      });
    /** Lets a step of the city's time pass and says where the car is, and waits until the server has lived it. */
    const step = async () => {
      stepping = true;
      passed += STEP;
      // The step is lived when a tick of the rules has seen the move: one that ran before it was read saw the old place.
      const move = ++seq;
      let lived = false;
      look = () => {
        lived ||= body().ack === move;
      };
      c.ws.send(writeInput({ seq: move, x: car.x, y, z: car.z, yaw: car.yaw, gas: 0, steer: 0, flags: 0 }));
      await until(() => lived, `step ${move}`);
      stepping = false;
    };
    const wait = async (seconds: number) => {
      for (let i = 0; i < (seconds * 1000) / STEP; i++) await step();
    };
    /** Drives along points like a car, gathering speed and braking at 3 m/s2, and stops. */
    async function drive(line: number[], top = 20) {
      let left = 0;
      for (let i = 0, [px, pz] = [car.x, car.z]; i < line.length; [px, pz] = [line[i]!, line[i + 1]!], i += 2)
        left += Math.hypot(line[i]! - px, line[i + 1]! - pz);
      let speed = 0;
      const seconds = STEP / 1000;
      for (let i = 0; i < line.length; ) {
        speed = Math.max(1, Math.min(top, speed + 3 * seconds, Math.sqrt(6 * Math.max(0, left))));
        let travel = speed * seconds;
        while (travel > 0 && i < line.length) {
          const [dx, dz] = [line[i]! - car.x, line[i + 1]! - car.z];
          const far = Math.hypot(dx, dz);
          const part = Math.min(far, travel);
          if (far > 1e-6) {
            car.x += (dx / far) * part;
            car.z += (dz / far) * part;
            car.yaw = Math.atan2(dx, dz);
          }
          travel -= part;
          left -= part;
          if (part >= far) i += 2;
        }
        await step();
      }
      await wait(1.5);
    }
    await say({ type: 'me' });
    await next('me', 0);
    const balance = async () => {
      const from = events().length;
      await say({ type: 'me' });
      return (await next('me', from)).balance;
    };
    connections.push({ all: (type) => all(type) });
    return { c, car, body, events, all, say, next, step, wait, drive, balance };
  }

  let bot = await enter();
  assert.equal(await bot.balance(), SEED);

  /** Sends a command and hands back what came of it. */
  async function ask<T extends PlayEvent['type']>(cmd: PlayCommand, type: T) {
    const from = bot.events().length;
    await bot.say(cmd);
    return bot.next(type, from);
  }

  // Exploring: the first goal leads to the square in the middle of the city.
  const square = PLACES.find((p) => p.code === 'amir-temur')!;
  await bot.drive([square.x + 20, 0, square.x + 20, square.z + 20]);
  assert.ok(
    bot.all('found', 0).some((e) => e.code === 'amir-temur'),
    'the square is found',
  );
  bot.car.yaw = Math.atan2(square.x - bot.car.x, square.z - bot.car.z);
  await bot.wait(0.5);
  await bot.say({ type: 'photo' });
  await bot.wait(1);
  const album = await ask({ type: 'me' }, 'album');
  assert.equal(album.places.find((p) => p.code === 'amir-temur')?.photo, true, 'the square is in the album');

  /** Takes an order and goes wherever the server says next, until the job is done. */
  async function work(kind: JobKind) {
    await bot.wait(6); // a moment between orders
    const offer = await ask({ type: 'job', kind, do: 'ask' }, 'job');
    assert.equal(offer.state, 'offered');
    const start = bot.events().length;
    await bot.say({ type: 'job', kind, do: 'accept' });
    let at = await bot.next('job', start);
    const step = (e: typeof at) => `${e.state} ${e.stop} ${e.target}`;
    while (at.state === 'accepted' || at.state === 'picked_up') {
      const before = step(at);
      await bot.drive([...at.route, ...at.target]);
      // Stand until something new is said: boarding, the countdown of a race, the hand over.
      const end = performance.now() + 60_000;
      while (step((at = bot.all('job', start).at(-1)!)) === before) {
        assert.ok(performance.now() < end, `${kind}: nothing happened at ${at.target}`);
        await bot.step();
      }
    }
    assert.equal(at.state, 'done', `${kind}: ${at.why}`);
    assert.ok(at.earned !== undefined && at.earned >= 0);
    return at.earned;
  }
  for (const kind of ['taxi', 'delivery', 'bus'] as const) assert.ok((await work(kind)) > 0, `${kind} pays`);
  await work('race'); // alone and stopping at the gates there may be no medal, and then no pay
  assert.ok(
    bot.all('money').some((e) => e.reason === 'refuel' && e.delta < 0),
    'fuel is bought',
  );

  // Fast travel back to a place already found, for a fare.
  await bot.drive([500, -500]);
  const fare = await ask({ type: 'travel', code: 'amir-temur' }, 'money');
  assert.ok(fare.reason === 'travel' && fare.delta < 0, `${fare.reason} ${fare.delta}`);
  // It sets the car down somewhere on the streets by the square: a client goes on from where the server put it.
  const off = Math.hypot(bot.body().x - square.x, bot.body().z - square.z);
  assert.ok(off <= Math.max(square.reach, 100) + 1, `travel sets the car down by the square, not ${off} m off`);
  Object.assign(bot.car, { x: bot.body().x, z: bot.body().z });

  // Property: drive out to the house and buy it.
  await bot.drive([500, 100, 2305, 100], 40);
  const building = await ask({ type: 'property', do: 'look' }, 'building');
  assert.equal(building.id, 'w1');
  const spend = async (cmd: PlayCommand) => {
    const paid = await ask(cmd, 'money');
    assert.ok(paid.delta < 0, `${paid.reason} ${paid.delta}`);
    return -paid.delta;
  };
  const here = { building: building.id };
  assert.equal(await spend({ type: 'property', do: 'buy', ...here }), building.price);

  // A teahouse in it, one pair of hands and a renovation; a day later both the rent and the takings are there.
  await spend({ type: 'business', do: 'open', kind: 'teahouse', ...here });
  await spend({ type: 'business', do: 'supply', hours: 24, ...here });
  await spend({ type: 'business', do: 'hire', ...here });
  await spend({ type: 'property', do: 'renovate', ...here });
  ahead += 86_400_000;
  await bot.wait(1);
  const collecting = bot.events().length;
  const asked = Date.now();
  await bot.say({ type: 'property', do: 'collect' });
  await until(() => bot.all('money', collecting).length >= 2, 'rent and takings');
  assert.ok(bot.all('money', collecting).every((e) => e.delta > 0));
  // The server does not wait for the database, so the row is looked at until it holds what the collecting left.
  const deed = () =>
    rows(
      'select d.business, d.renovations from game.deed d join game.player p on p.id = d.player_id where p.account_id = $1',
      [account],
    );
  let [kept] = await deed();
  for (const end = real() + 20_000; real() < end && !(kept?.business?.at >= asked); ) {
    await new Promise((r) => setTimeout(r, 50));
    [kept] = await deed();
  }
  const { kind, staff, till } = kept.business;
  assert.deepEqual([kind, staff, till, kept.renovations], ['teahouse', 1, 0, 1]);

  // The server is restarted: the money, the album and what stands in the building come back from the database.
  const saved = await bot.balance();
  bot.c.ws.close();
  await new Promise((r) => setTimeout(r, 300));
  await server.stop();
  // Another copy of the feature, with rules of its own that know nothing yet.
  const restarted = '../../src/play/index.ts?restarted';
  server = await start((await import(restarted)).default);
  bot = await enter();
  assert.equal(await bot.balance(), saved);
  const again = await ask({ type: 'me' }, 'album');
  assert.equal(again.places.find((p) => p.code === 'amir-temur')?.photo, true);
  // Back to the house, should a slow database have put the bot at the city's start.
  await bot.drive([2305, 100]);
  const looking = bot.events().length;
  const seen = await ask({ type: 'property', do: 'look' }, 'building');
  assert.deepEqual([seen.id, seen.level], ['w1', 1]);
  const trade = await bot.next('business', looking);
  assert.deepEqual([trade.kind, trade.staff], ['teahouse', 1]);

  // The shop sells to accounts once the store keeps box openings (SRV-30); until then it refuses and takes nothing.
  // shortcut: both ways are here while that store is on its way; drop the refusal when it is on main.
  if ((seeding as { keepsOpenings?: boolean }).keepsOpenings) {
    assert.equal(await spend({ type: 'shop', do: 'buy', code: 'anor' }), PAINTS.anor.price);
    assert.equal(await spend({ type: 'shop', do: 'box' }), BOX.price);
  } else {
    const before = await bot.balance();
    const refused = async (cmd: PlayCommand) => (await ask(cmd, 'refused')).code;
    assert.equal(await refused({ type: 'shop', do: 'buy', code: 'anor' }), 'shop-not-yet');
    assert.equal(await refused({ type: 'shop', do: 'box' }), 'shop-not-yet');
    assert.equal(await bot.balance(), before);
  }

  const sold = await ask({ type: 'property', do: 'sell', ...here }, 'money');
  assert.ok(sold.delta > 0 && sold.delta < building.price, 'selling gives back less than was paid');

  // Nothing appears or disappears: what was said adds up, and so does what the database holds.
  const end = await bot.balance();
  assert.equal(SEED + money().reduce((sum, e) => sum + e.delta, 0), end, 'every change was told');
  const moved = money().length;
  bot.c.ws.close();
  await server.stop();

  const entries = await rows(
    `select e.delta::bigint as delta, e.balance_after::bigint as after, e.reason from game.wallet_entry e
       join game.wallet w on w.id = e.wallet_id join game.player p on p.id = w.player_id
      where p.account_id = $1 order by e.id`,
    [account],
  );
  assert.equal(entries.length, moved + 1, 'one row for every change, and the seed');
  let sum = 0;
  for (const e of entries) assert.equal((sum += Number(e.delta)), Number(e.after), `after ${e.reason}`);
  assert.equal(sum, end);
  const [wallet] = await rows(
    'select w.balance from game.wallet w join game.player p on p.id = w.player_id where p.account_id = $1',
    [account],
  );
  assert.equal(Number(wallet.balance), end);
  assert.deepEqual(
    await rows('select 1 from game.deed d join game.player p on p.id = d.player_id where p.account_id = $1', [account]),
    [],
  );
  const jobs = await rows(
    'select o.kind, o.state from game.job_order o join game.player p on p.id = o.player_id where p.account_id = $1 order by o.kind',
    [account],
  );
  // A race is not kept as an order (play.ts `record`).
  assert.deepEqual(
    jobs.map((j) => `${j.kind} ${j.state}`),
    ['bus done', 'delivery done', 'taxi done'],
  );
});
