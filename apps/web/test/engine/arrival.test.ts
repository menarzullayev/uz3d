import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArrival } from '../../src/engine/arrival.ts';
import { createCtx } from '../../src/engine/feature.ts';
import type { Stage } from '../../src/engine/stage.ts';

const soon = (ms = 5) => new Promise((next) => setTimeout(next, ms));
/** A page whose city draws the ground when the test says so. */
function page(state: string, pause = { word: 400, ground: 400 }) {
  const ctx = createCtx({} as Stage, new URLSearchParams());
  const wait = { hidden: false, querySelector: () => null } as unknown as HTMLElement;
  const arrival = createArrival(ctx, wait, pause);
  const asked: [number, number][] = [];
  let draw = () => {};
  const settled = (x: number, z: number) => {
    asked.push([x, z]);
    return new Promise<void>((done) => (draw = done));
  };
  const position = { x: 90, y: 0, z: -90 };
  ctx.provide('world', { settled } as never);
  ctx.provide('player', { position } as never);
  const link = { state };
  ctx.provide('link', link as never);
  const go = (x: number, z: number) => {
    ctx.emit('net:place', { x, y: 0, z, yaw: 0, onFoot: false } as never);
    Object.assign(position, { x, z });
  };
  return { ctx, wait, arrival, asked, position, link, go, draw: () => draw() };
}

test('the first picture waits for the ground where the server puts the player', async () => {
  const p = page('connecting');
  let done = false;
  const first = p.arrival.first().then(() => (done = true));
  await soon(20);
  assert.deepEqual(p.asked, [], 'nothing is asked for before the place is known');
  p.go(-3700, -1800);
  await soon();
  assert.deepEqual(p.asked, [[-3700, -1800]]);
  assert.equal(done, false);
  p.draw();
  await first;
  assert.ok(p.ctx.find('settleLater'), 'the city was told that the place comes later');
});

test('without a place it is where the car stands: no server, or a door before the game', async () => {
  for (const state of ['off', 'closed', 'signed-out']) {
    const p = page(state);
    const first = p.arrival.first();
    await soon();
    assert.deepEqual(p.asked, [[90, -90]], state);
    p.draw();
    await first;
  }
  const silent = page('connecting', { word: 30, ground: 30 });
  await silent.arrival.first(); // neither a place nor the ground ever comes
  assert.deepEqual(silent.asked, [[90, -90]]);
});

test('a place told while the ground of another one is coming is waited for too', async () => {
  const p = page('signed-out');
  let done = false;
  const first = p.arrival.first().then(() => (done = true));
  await soon();
  p.go(-3700, -1800);
  p.draw(); // the ground of where the car stood
  await soon();
  assert.deepEqual(p.asked, [
    [90, -90],
    [-3700, -1800],
  ]);
  assert.equal(done, false);
  p.draw();
  await first;
});

test('a player put across the city later sees the loading screen until the ground is there, a corrected one does not', async () => {
  const p = page('off');
  const first = p.arrival.first();
  await soon();
  p.draw();
  await first;
  p.wait.hidden = true; // as main.ts does
  p.go(95, -92);
  assert.equal(p.wait.hidden, true);
  const scene = { phase: 'asking' };
  p.ctx.provide('scene', scene as never);
  p.go(3700, 1800);
  assert.equal(p.wait.hidden, true, 'not in the middle of the first scene');
  scene.phase = 'driving';
  p.go(-3700, -1800);
  assert.equal(p.wait.hidden, false);
  p.draw();
  await soon();
  assert.equal(p.wait.hidden, true);
});
