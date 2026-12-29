// Race times in a real database, as the game server's own role: best of all time and of the week, with the ghost.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { decodeGhost } from '@uz3d/core/ghost';
import pg from 'pg';
import { raceStore } from '../../src/race/store.ts';
import { until } from '../client.ts';
import { news, TRACK, world } from '../racing.ts';

const admin = process.env.TEST_DATABASE_URL!;
const url = process.env.TEST_GAME_DATABASE_URL!;
assert.ok(admin && url, 'run through `pnpm test`, which starts the database');
const db = new pg.Client({ connectionString: admin });
before(() => db.connect());
after(() => db.end());

const rows = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
async function account(): Promise<string> {
  const [a] = await rows('insert into iam.account (public_code) values ($1) returning id', [randomUUID().slice(0, 12)]);
  await db.query('insert into game.player (account_id) values ($1)', [a.id]);
  return a.id;
}
/** This week's period: the Monday in Tashkent, UTC+5 all year. */
const WEEK = () => {
  const d = new Date(Date.now() + 5 * 3_600_000);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return `w:${d.toISOString().slice(0, 10)}`;
};
const times = (who: string) =>
  rows(
    `select b.period, b.time_ms, b.ghost from game.best_time b join game.player p on p.id = b.player_id
     where p.account_id = $1 order by b.period`,
    [who],
  );

test('a finish is kept with its ghost, a slower one changes nothing but its week', async () => {
  const who = await account();
  const w = await world({}, url);
  const car = await w.car(who);
  const run = async (speed: number) => {
    const [grids, results] = [news(car.slow, 'grid').length, news(car.slow, 'results').length];
    car.join();
    await until(() => news(car.slow, 'grid').length > grids, 'the grid', 8000);
    const g = await car.grid();
    while (Date.now() < g.startAt) await new Promise((r) => setTimeout(r, 20));
    await car.drive(0, 85, speed);
    await until(() => news(car.slow, 'results').length > results, 'the results', 8000);
  };
  try {
    await run(40);
    const first = await until(() => news(car.slow, 'done').find((m) => m.best), 'told it is a best');
    assert.equal(first.best, 'all');
    const kept = await times(who);
    assert.deepEqual(
      kept.map((r) => [r.period, r.time_ms]),
      [
        ['all', first.ms],
        [WEEK(), first.ms],
      ],
    );
    const path = await decodeGhost(TRACK.gates[0]!, kept[0].ghost);
    assert.ok(path.length > 5 && path.at(-1)!.z > 70, `${path.length} samples to ${path.at(-1)!.z}`);

    // a week that is over
    await db.query("update game.best_time set period = 'w:2020-01-06' where period like 'w:%'");
    // back to the start, as one who drives round would be
    await car.drive(0, -20, 60);
    await run(20);
    await until(() => news(car.slow, 'done').filter((m) => m.best === 'week').length === 1, 'the best of this week');
    // the week that was over stays until the account service clears it
    assert.deepEqual(
      (await times(who)).map((r) => [r.period, r.time_ms > first.ms]),
      [
        ['all', false],
        ['w:2020-01-06', false],
        [WEEK(), true],
      ],
    );
    const [track] = await rows('select length_m, st_npoints(path) as n from game.race_track where code = $1', ['test']);
    assert.deepEqual([Number(track.length_m), track.n], [80, 3]);
  } finally {
    car.ws.close();
    await w.server.stop();
  }
});

interface Racer {
  born: string;
  signedIn: boolean;
  banned: number;
  level: number;
}

test('a finished week’s ten fastest are paid once, whoever asks and however often', async () => {
  const track = { ...TRACK, code: 'week-a' };
  const [{ monday }] = await rows(
    `select to_char(date_trunc('week', now() at time zone 'Asia/Tashkent') - interval '14 days', 'YYYY-MM-DD') as monday`,
  );
  const [store, other] = [raceStore(url), raceStore(url)];
  const game = new pg.Client({ connectionString: url });
  await game.connect();
  game.on('error', () => {});
  try {
    // this week's track is put down, and nothing is paid yet
    await store.week([track]);
    const [{ id }] = await rows(`select id from game.race_track where code = 'week-a'`);
    await db.query('insert into game.week_race (week, track_id) values ($1, $2)', [monday, id]);
    /** `banned`: the day of the week (0 is its Monday) a one-day suspension began on. */
    const racer = async (
      ms: number,
      { born = '1990-01-01', signedIn = true, banned, level = 3 }: Partial<Racer> = {},
    ) => {
      const who = await account();
      await db.query('update game.player set level = $2 where account_id = $1', [who, level]);
      await db.query('update iam.account set birth_date = $2 where id = $1', [who, born]);
      if (signedIn)
        await db.query(`insert into iam.identity (account_id, provider, subject) values ($1, 'google', $2)`, [
          who,
          randomUUID(),
        ]);
      if (banned !== undefined)
        await db.query(
          `insert into social.sanction (account_id, kind, reason, active)
           select $1, 'suspension', '{"uz":"x"}', tstzrange(t, t + interval '1 day')
           from (select ($2::date + $3::int)::timestamp at time zone 'Asia/Tashkent' as t) x`,
          [who, monday, banned],
        );
      await db.query(
        `insert into game.best_time (track_id, player_id, period, time_ms)
         select $1, id, $3, $4 from game.player where account_id = $2`,
        [id, who, `w:${monday}`, ms],
      );
      return who;
    };
    const fair: string[] = [];
    // the first served a suspension that was over before the week began
    for (let i = 0; i < 11; i++) fair.push(await racer(60_000 + i, i ? {} : { banned: -9 }));
    // faster than all of them, and not paid: a guest, a teenager, a newcomer, somebody suspended during the week
    await racer(10_000, { signedIn: false });
    await racer(10_001, { born: `${new Date().getFullYear() - 14}-01-01` });
    await racer(10_002, { level: 2 });
    await racer(10_003, { banned: 2 });
    const paid = () =>
      rows(
        `select p.account_id as who, e.delta::int as delta from game.wallet_entry e
         join game.wallet w on w.id = e.wallet_id join game.player p on p.id = w.player_id
         where e.idempotency_key like $1 order by e.delta desc, e.idempotency_key`,
        [`week-race:${monday}@%`],
      );

    // a server killed before the commit has paid nobody
    const [{ pid }] = (await game.query('select pg_backend_pid() as pid')).rows;
    await game.query('begin');
    assert.equal((await game.query('select game.pay_week_race($1) as n', [monday])).rows[0].n, 10);
    await db.query('select pg_terminate_backend($1)', [pid]);
    assert.deepEqual(await paid(), []);

    await Promise.all([store.week([track]), other.week([track])]);
    await store.week([track]);
    const got = await paid();
    assert.deepEqual(
      got.map((r) => r.delta),
      [150_000, 100_000, 70_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000],
    );
    assert.deepEqual(
      got.slice(0, 3).map((r) => r.who),
      fair.slice(0, 3),
    );
    assert.deepEqual(new Set(got.map((r) => r.who)), new Set(fair.slice(0, 10)));
    const badges = await rows(
      `select p.account_id as who from game.player_achievement b join game.player p on p.id = b.player_id
       join game.achievement a on a.id = b.achievement_id where a.code = 'week-race' and p.account_id = any($1)`,
      [fair],
    );
    assert.equal(badges.length, 10);

    // the running week is not paid, and the game's role cannot take a payment back
    const [{ n }] = await rows(
      `select game.pay_week_race(date_trunc('week', now() at time zone 'Asia/Tashkent')::date) as n`,
    );
    assert.equal(n, 0);
    const again = new pg.Client({ connectionString: url });
    await again.connect();
    await assert.rejects(again.query('update game.week_race set paid_at = null'), /permission denied/);
    await again.end();
  } finally {
    await Promise.all([store.end(), other.end(), game.end().catch(() => {})]);
  }
});
