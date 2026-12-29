// Race times in a real database, as the game server's own role: best of all time and of the week, with the ghost.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { decodeGhost } from '@uz3d/core/ghost';
import pg from 'pg';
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
