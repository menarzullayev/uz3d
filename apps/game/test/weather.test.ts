// One weather for everybody: the source, our own schedule without it, slow changes, and nothing personal asked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slowFromServer, type Weather } from '@uz3d/core';
import type { GameCtx, Player } from '../src/feature.ts';
import { startServer } from '../src/server.ts';
import { KINDS, kindOf, SOURCE, scheduled, weatherFeature } from '../src/weather/index.ts';
import { connect, until } from './client.ts';

type Told = Weather & { type: string; over: number; id: number };
const MINUTE = 60_000;
const settle = () => new Promise((r) => setImmediate(r));

/** The feature with a hand-wound clock: what it asks the source, and what each player is told. */
function city(answer?: () => unknown) {
  const asked: string[] = [];
  const said: Told[] = [];
  const clock = { now: Date.UTC(2026, 6, 1, 12), deaf: false };
  const services: { weather?: { now(): Weather } } = {};
  const f = weatherFeature({
    url: answer && SOURCE,
    fetch: async (url) => {
      asked.push(String(url));
      return new Response(JSON.stringify(answer!()));
    },
  });
  f.start!({
    now: () => clock.now,
    // only what the page's own reading of the protocol takes
    say: (id: number, m: unknown) => !clock.deaf && said.push({ ...(slowFromServer.parse(m) as Told), id }) > 0,
    provide: (name: string, service: unknown) => Object.assign(services, { [name]: service }),
  } as unknown as GameCtx);
  const join = (id: number) => f.join!({ body: { id } } as Player);
  const pass = async (ms: number) => {
    clock.now += ms;
    f.tick!(0.05);
    await settle();
    f.tick!(0.05);
  };
  return { asked, said, clock, services, join, pass };
}
const reading = (weather_code: number, wind_speed_10m = 8, visibility = 20_000) => ({
  current: { weather_code, wind_speed_10m, visibility },
});

test('the codes of the source become our eight kinds', () => {
  const kinds = [0, 2, 3, 53, 65, 73, 48, 95].map((c) => kindOf(c));
  assert.deepEqual(kinds, ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'snow', 'fog', 'rain']);
  assert.equal(kindOf(1, 3000), 'dust');
  assert.equal(new Set([...kinds, 'dust']).size, Object.keys(KINDS).length);
});

test('our own schedule: the same for the same half hour, within 0..1, no snow in summer', () => {
  const july = Date.UTC(2026, 6, 1);
  assert.deepEqual(scheduled(july), scheduled(july + 29 * MINUTE));
  for (let half = 0; half < 48 * 60; half++) {
    const w = scheduled(july + half * 30 * MINUTE);
    assert.ok(Object.values(w).every((v) => v >= 0 && v <= 1));
    assert.equal(w.snow, 0);
  }
});

test('without a source a newcomer is told the weather once, at once', async () => {
  const c = city();
  c.join(1);
  await c.pass(1000);
  await c.pass(1000);
  assert.equal(c.said.length, 1);
  const { type, over, id, ...w } = c.said[0]!;
  assert.deepEqual([type, over, id], ['weather', 0, 1]);
  assert.deepEqual(w, scheduled(c.clock.now));
  assert.equal(c.asked.length, 0);
});

test('the real weather comes in slowly, and is asked for every quarter of an hour', async () => {
  const c = city(() => reading(65, 20));
  c.join(1);
  await c.pass(1000);
  assert.equal(c.asked.length, 0, 'not at once');
  await c.pass(30_000);
  assert.deepEqual(c.asked, [SOURCE]);
  // only the place: no key, no name, nothing of anybody
  assert.deepEqual([...new URL(c.asked[0]!).searchParams.keys()], ['latitude', 'longitude', 'current']);
  const [now, next] = c.said.slice(-2);
  assert.equal(now!.over, 0);
  assert.deepEqual([next!.rain, next!.wind, next!.over], [0.8, 0.5, 300]);
  // a minute and a half in, a newcomer hears the mix there is and what is left of the change
  c.said.length = 0;
  await c.pass(90_000);
  c.join(2);
  await c.pass(0);
  assert.deepEqual(
    c.said.map((m) => [m.id, m.over]),
    [
      [2, 0],
      [2, 210],
    ],
  );
  assert.ok(c.said[0]!.rain > 0 && c.said[0]!.rain < 0.8);
  await c.pass(13 * MINUTE);
  assert.equal(c.asked.length, 1);
  await c.pass(MINUTE);
  assert.equal(c.asked.length, 2);
});

test('a source that fails or says nonsense is our own schedule, also after it has been silent for long', async () => {
  let body: unknown = { current: { weather_code: 'x' } };
  const c = city(() => body);
  c.join(1);
  await c.pass(31_000);
  const { type: _, over: __, id: ___, ...w } = c.said.at(-1)!;
  assert.deepEqual(w, scheduled(c.clock.now));
  body = reading(73);
  await c.pass(15 * MINUTE);
  assert.equal(c.said.at(-1)!.snow, 0.8);
  body = {};
  for (let i = 0; i < 4; i++) await c.pass(15 * MINUTE);
  assert.equal(c.said.at(-1)!.snow, 0);
});

test('two who play hear the same, the server can ask it too, and a clock set back breaks nothing', async () => {
  const c = city(() => reading(65, 20));
  c.join(1);
  c.join(2);
  await c.pass(31_000);
  const of = (who: number) => c.said.filter((m) => m.id === who).map(({ id: _, ...m }) => m);
  assert.deepEqual(of(1), of(2));
  await c.pass(150_000);
  assert.equal(c.services.weather!.now().rain, 0.4, 'half way');
  c.clock.now -= 60 * MINUTE;
  assert.ok(Object.values(c.services.weather!.now()).every((v) => v >= 0 && v <= 1));
});

test('one who reads slowly hears it on a later tick', async () => {
  const c = city();
  c.clock.deaf = true;
  c.join(1);
  await c.pass(1000);
  c.clock.deaf = false;
  await c.pass(50);
  assert.equal(c.said.length, 1);
});

test('over a real socket a newcomer hears the weather right after the welcome', async () => {
  const game = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 2, city: 'test', spawn: [0, 0.6, 0, 0] },
    features: [weatherFeature()],
  });
  try {
    const c = await connect(game.port);
    c.hello();
    await c.welcome();
    const m = await until(() => c.slow.find((x) => x.type === 'weather'), 'the weather');
    assert.equal(m.type === 'weather' && m.over, 0);
    c.ws.close();
  } finally {
    await game.stop();
  }
});
