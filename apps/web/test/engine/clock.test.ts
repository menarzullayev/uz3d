import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createClock } from '../../src/engine/clock.ts';
import { createDay, hourAt, NOON } from '../../src/engine/day.ts';
import { createCtx } from '../../src/engine/feature.ts';
import { QUALITY, type Stage } from '../../src/engine/stage.ts';

const open = (search = '') => {
  const day = createDay(new THREE.Scene(), QUALITY.low);
  const ctx = createCtx({ day, floor: 0 } as unknown as Stage, new URLSearchParams(search));
  return { ctx, day, clock: createClock(ctx) };
};
const HOUR = 3_600_000;
/** Gives the page a line to a server that says one kind of message when the test does. */
function line(ctx: ReturnType<typeof open>['ctx'], type: string) {
  let hear = (_: object) => {};
  ctx.provide('link', { on: (t: string, f: typeof hear) => void (t === type && (hear = f)) } as never);
  return (m: object) => hear(m);
}

test('the light follows the clock of the server as soon as it answers, whatever this device believes', () => {
  const { ctx, day, clock } = open();
  const answer = line(ctx, 'pong');
  clock.listen();
  assert.ok(Math.abs(day.hour - hourAt(Date.now())) < 0.1);
  const server = Date.now() + 5 * HOUR + 12 * 60_000;
  answer({ at: Date.now(), server });
  assert.ok(Math.abs(ctx.use('now')() - server) < 1000);
  assert.ok(Math.abs(day.hour - hourAt(server)) < 0.1, 'at once, not at the next step');
  answer({ at: Date.now(), server: 17 });
  assert.ok(Math.abs(ctx.use('now')() - server) < 1000, 'a server that sends no real time is not believed');
});

test('an hour in the address stops the clock, nonsense does not', () => {
  assert.equal(open('hour=21.5').day.hour, 21.5);
  assert.equal(open('hour=24').day.hour, 0);
  assert.equal(open('still').day.hour, NOON);
  for (const bad of ['hour=abc', 'hour=', 'hour=-3', 'hour=99', 'hour=NaN'])
    assert.ok(Math.abs(open(bad).day.hour - hourAt(Date.now())) < 0.1, bad);
});

test('the shadows lie where the player is, and stay when there is none', () => {
  const { ctx, clock } = open();
  clock.frame(1);
  assert.equal(ctx.stage.floor, 0);
  ctx.provide('player', { position: { x: 0, y: 87, z: 0 } } as never);
  clock.frame(2);
  assert.equal(ctx.stage.floor, 87);
});

test('the clouds go on over midnight', () => {
  const { day, clock } = open('hour=3');
  const drift = () => {
    const dome = (day.sky.parent as THREE.Scene).getObjectByName('sky') as THREE.Mesh;
    return (dome.material as THREE.ShaderMaterial).uniforms.drift.value as number;
  };
  clock.frame(1);
  day.set(23.99, 71 * 60_000);
  const before = drift();
  day.set(0.01, 71.1 * 60_000);
  assert.ok(drift() > before && drift() - before < 0.05);
});

test('the weather is of the server, unless the address holds one', () => {
  const rain = { type: 'weather', cloud: 1, rain: 0.7, snow: 0, fog: 0, dust: 0, wind: 0.5, over: 0 };
  const here = open();
  const say = line(here.ctx, 'weather');
  here.clock.listen();
  say(rain);
  assert.equal(here.day.weather.rain, 0.7);
  const held = open('weather=snow:0.4,cloud:1');
  const sayToo = line(held.ctx, 'weather');
  held.clock.listen();
  sayToo(rain);
  assert.deepEqual([held.day.weather.snow, held.day.weather.rain], [0.4, 0]);
  for (const nonsense of ['rain:7', '', 'rian:0.5']) {
    const { ctx, clock, day } = open(`weather=${nonsense}`);
    const told = line(ctx, 'weather');
    clock.listen();
    told(rain);
    assert.equal(day.weather.rain, 0.7, `"${nonsense}" holds nothing`);
  }
});
