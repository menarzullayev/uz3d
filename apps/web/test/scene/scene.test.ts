import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createDirector } from '../../src/engine/director.ts';
import { createCtx } from '../../src/engine/feature.ts';
import scene, { BOARDING, createScene, FLYING, HERO, type Phase } from '../../src/scene/index.ts';
import { createLean } from '../../src/scene/lean.ts';
import { frame, hourOf, isPlace, PLACES, placeOf, SUNSET } from '../../src/scene/places.ts';

test('every place shows the whole car and what it is known by, on a wide screen and on a phone', () => {
  for (const [name, place] of Object.entries(PLACES))
    for (const aspect of [16 / 9, 9 / 19.5]) {
      const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 5000);
      const { eye, aim } = frame(place, 12, aspect);
      camera.position.copy(eye);
      camera.lookAt(aim);
      camera.updateMatrixWorld();
      const at = (x: number, y: number, z: number) => new THREE.Vector3(x, 12 + y, z).project(camera);
      const top = at(place.sight.x, place.sight.top, place.sight.z);
      assert.ok(
        Math.abs(top.x) < 0.6 && top.y > -0.2 && top.y < 0.98,
        `${name} ${aspect.toFixed(2)}: top at ${top.x} ${top.y}`,
      );
      const [s, c] = [Math.sin(place.car.yaw), Math.cos(place.car.yaw)];
      for (const [ahead, side] of [
        [2.2, 0.9],
        [2.2, -0.9],
        [-2.2, 0.9],
        [-2.2, -0.9],
      ])
        for (const up of [0, 1.45]) {
          const p = at(place.car.x + s * ahead + c * side, up, place.car.z + c * ahead - s * side);
          assert.ok(
            Math.abs(p.x) < 1 && Math.abs(p.y) < 1,
            `${name} ${aspect.toFixed(2)}: the car is cut at ${p.x} ${p.y}`,
          );
        }
    }
});

test('the phases go forward only, each is told once, and without a place there is no scene', () => {
  const told: Phase[] = [];
  const scene = createScene('tower', (phase) => told.push(phase));
  for (const phase of ['living', 'living', 'boarding', 'asking', 'flying', 'driving', 'still'] as Phase[])
    scene.go(phase);
  assert.deepEqual(told, ['living', 'boarding', 'flying', 'driving']);
  const none = createScene(undefined, () => assert.fail());
  none.go('living');
  assert.equal(none.phase, 'driving');
});

Object.assign(globalThis, { innerWidth: 200, innerHeight: 100 });
/** The feature with everything it leans on, and the page's listeners, counted. */
async function started(address: string, { hero = true, calm = false, over = false } = {}) {
  const heard = new Map<string, Set<(e: unknown) => void>>();
  const page = globalThis as unknown as Record<string, unknown>;
  page.addEventListener = (kind: string, f: () => void) => heard.set(kind, (heard.get(kind) ?? new Set()).add(f));
  page.removeEventListener = (kind: string, f: () => void) => heard.get(kind)?.delete(f);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
  const ctx = createCtx({ camera } as never, new URLSearchParams(address));
  const director = createDirector(camera, { classList: { add() {}, remove() {} } as never });
  ctx.provide('director', director);
  ctx.provide('fx', { calm, on: () => !calm } as never);
  const [told, placed]: [Phase[], unknown[]] = [[], []];
  ctx.on('scene:phase', ({ phase }) => told.push(phase));
  ctx.on('net:place', (p) => placed.push(p));
  scene.start(ctx);
  if (over) ctx.use('scene').go('driving');
  ctx.emit('ready', undefined);
  if (hero) ctx.emit('hero:ready', undefined);
  await 0;
  await 0;
  const listening = () => [...heard.values()].reduce((n, set) => n + set.size, 0);
  const press = (inDialog = false) => {
    for (const f of heard.get('pointerdown') ?? []) f({ target: { closest: () => (inDialog ? {} : null) } });
  };
  /** Frames in which the player's own camera stands at home. */
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) {
      camera.position.set(1, 2, 3);
      director.frame(0.05);
    }
  };
  return { ctx, heard, camera, director, told, placed, listening, press, run };
}

test('the car is put at the place once there is a line and all who will listen to it, late ones left out', () => {
  // The listeners of `net:place` ask for the line; `startAll` refuses to start a game that waits for a late feature.
  assert.deepEqual(scene.after, ['net', 'ui']);
});

test('a visit without a scene is left alone', async () => {
  for (const address of ['', '?scene=nowhere']) {
    const s = await started(address);
    assert.deepEqual([s.told, s.placed, s.listening(), s.director.busy], [[], [], 0, false]);
    assert.equal(s.ctx.use('scene').phase, 'driving');
  }
});

test('a press takes the scene from the living picture to the wheel, and everything is given back', async () => {
  const s = await started('?scene=tower&debug');
  assert.equal(s.placed.length, 1);
  s.run(0.05);
  const still = frame(PLACES.tower, 0, 16 / 9).eye;
  assert.ok(s.camera.position.distanceTo(still) < 0.02, 'it sets off from the frame of the still picture');
  s.run(3);
  assert.ok(s.camera.position.distanceTo(new THREE.Vector3(1, 2, 3)) > 100, 'the camera is at the place');
  s.press(true);
  s.run(1);
  assert.deepEqual(s.told, ['living'], 'a press in a dialog is an answer to it');
  assert.equal(s.ctx.use('scene').hour(12), SUNSET);
  s.press();
  s.run(BOARDING + FLYING / 2);
  const between = s.ctx.use('scene').hour(23);
  assert.ok(between > 19 && between < 22.9, `the hour goes on in the flight: ${between}`);
  s.run(FLYING / 2 + 0.5);
  assert.equal(s.ctx.use('scene').hour(23), 23);
  assert.deepEqual(s.told, ['living', 'boarding', 'flying', 'driving']);
  assert.deepEqual([s.listening(), s.director.busy, s.camera.position.toArray()], [0, false, [1, 2, 3]]);
});

test('for a visitor a press alone does not board: the page asks first', async () => {
  const s = await started('?scene=tower');
  s.press();
  s.run(BOARDING);
  assert.deepEqual(s.told, ['living']);
});

test('the hour goes from sunset forward to the city, over midnight too', () => {
  for (const city of [12, 18.5, 23, 3]) {
    assert.equal(hourOf(0, city), SUNSET);
    assert.ok(Math.abs(hourOf(1, city) - city) < 1e-9);
    let [before, went] = [SUNSET, 0];
    for (let part = 0.05; part <= 1.0001; part += 0.05) {
      const step = (hourOf(part, city) - before + 24) % 24;
      assert.ok(step >= 0 && step < 3.5, `${city}: a jump of ${step} h`);
      [before, went] = [hourOf(part, city), went + step];
    }
    assert.ok(went <= 24);
  }
});

test('a scene that was ended before it was seen takes no camera', async () => {
  const s = await started('?scene=tower', { over: true });
  assert.deepEqual([s.told, s.listening(), s.director.busy], [['driving'], 0, false]);
});

test('whoever takes the camera ends the scene', async () => {
  const s = await started('?scene=chorsu');
  s.director.take(() => true);
  assert.deepEqual([s.told, s.listening()], [['living', 'driving'], 0]);
});

test('visits go round the places', () => {
  assert.equal(new Set([0, 1, 2].map(placeOf)).size, 3);
  assert.equal(placeOf(3), placeOf(0));
  assert.ok(isPlace('tower') && !isPlace('toString') && !isPlace(null));
});

test('the picture stays still until the hero is by the car, but not for ever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = await started('?scene=tower', { hero: false });
  const first = frame(PLACES.tower, 0, 16 / 9).eye;
  for (const f of s.heard.get('pointermove') ?? []) f({ pointerType: 'mouse', clientX: 1, clientY: 1 });
  s.run(5);
  assert.deepEqual([s.told, s.camera.position.toArray()], [[], first.toArray()], 'the frame of the picture itself');
  s.ctx.emit('hero:ready', undefined);
  await 0;
  await 0;
  assert.deepEqual(s.told, ['living']);

  const alone = await started('?scene=tower', { hero: false });
  t.mock.timers.tick(HERO - 1);
  await 0;
  await 0;
  assert.deepEqual(alone.told, []);
  t.mock.timers.tick(1);
  await 0;
  await 0;
  assert.deepEqual(alone.told, ['living']);
});

const { x, z } = PLACES.tower.car;
const soon = () => new Promise((next) => setTimeout(next, 5));

test('where the server has the car as the scene shows it, nothing is moved; once one drives, everything is', async () => {
  const s = await started('?scene=tower&debug');
  const put: string[] = [];
  assert.equal(
    s.ctx.use('scene').arrive({ x: x + 1, z }, () => put.push('same')),
    false,
  );
  s.press();
  s.run(BOARDING + FLYING + 0.5);
  await soon();
  assert.equal(put.length, 0);
  assert.equal(
    s.ctx.use('scene').arrive({ x: 0, z: 0 }, () => put.push('driving')),
    false,
  );
  assert.deepEqual(put, ['driving']);
  const none = await started('');
  assert.equal(
    none.ctx.use('scene').arrive({ x, z }, () => put.push('no scene')),
    false,
  );
  assert.deepEqual(put, ['driving', 'no scene']);
});

test('whoever has another place gets in, and is put there behind the shut curtain, which opens on drawn ground', async () => {
  const s = await started('?scene=tower&debug');
  const order: string[] = [];
  const tell = (what: string) => async () => void order.push(`${what} ${s.ctx.use('scene').phase}`);
  s.ctx.provide('tiles' as never, { shut: tell('shut'), open: tell('open') } as never);
  s.ctx.provide('world', { settled: async (...at: number[]) => void order.push(`ground ${at}`) } as never);
  s.press();
  assert.equal(s.ctx.use('scene').arrive({ x: 90, z: -90 }, tell('put')), true);
  await soon();
  assert.deepEqual(order, [], 'the hero gets in first');
  s.run(BOARDING + 0.2);
  await soon();
  assert.deepEqual(order, ['shut flying', 'put flying', 'ground 90,-90', 'open driving']);
  s.run(0.1);
  assert.equal(s.director.busy, false, "the camera is the car's again");
});

test('the curtain opens also when the way behind it fails', async (t) => {
  t.mock.method(console, 'error', () => {});
  const s = await started('?scene=tower&debug');
  let open = 0;
  s.ctx.provide('tiles' as never, { shut: async () => {}, open: async () => void open++ } as never);
  s.ctx.provide('world', { settled: () => Promise.reject(new Error('no file')) } as never);
  s.press();
  s.ctx.use('scene').arrive({ x: 90, z: -90 }, () => {});
  s.run(BOARDING + 0.2);
  await soon();
  assert.equal(open, 1);
  assert.equal(s.ctx.use('scene').phase, 'driving');
});

test('without a curtain the loading screen hides the way: the scene is over before the car is moved', async () => {
  const s = await started('?scene=tower&debug');
  const seen: Phase[] = [];
  s.press();
  s.ctx.use('scene').arrive({ x: 90, z: -90 }, () => seen.push(s.ctx.use('scene').phase));
  s.run(BOARDING + 0.2);
  await soon();
  assert.deepEqual(seen, ['driving']);
});

test('who asked for less motion gets a camera that stands, and a short way home', async () => {
  const s = await started('?scene=tower&debug', { calm: true });
  s.run(4);
  assert.deepEqual(s.camera.position.toArray(), frame(PLACES.tower, 0, 16 / 9).eye.toArray());
  s.press();
  s.run(BOARDING + 2);
  assert.equal(s.told.at(-1), 'driving');
});

test('the camera leans after the pointer and the tilted phone, and lets go of both', () => {
  const heard = new Map<string, (e: unknown) => void>();
  const page = globalThis as unknown as Record<string, unknown>;
  page.addEventListener = (kind: string, f: () => void) => heard.set(kind, f);
  page.removeEventListener = (kind: string) => heard.delete(kind);
  let on = true;
  const lean = createLean(() => on);
  /** Where the eye comes to stand: it looks along -z, so the right hand is +x. */
  const settled = () => {
    let eye = new THREE.Vector3();
    for (let i = 0; i < 100; i++) lean.move((eye = new THREE.Vector3()), new THREE.Vector3(0, 0, -50), 0.05);
    return eye.toArray().map((v) => Math.round(v * 100) / 100 + 0);
  };
  assert.deepEqual(settled(), [0, 0, 0]);
  heard.get('pointermove')!({ pointerType: 'mouse', clientX: 200, clientY: 0 });
  assert.deepEqual(settled(), [0.7, 0.25, 0], 'to the right and up');
  heard.get('pointermove')!({ pointerType: 'touch', clientX: 0, clientY: 100 });
  assert.deepEqual(settled(), [0.7, 0.25, 0], 'a finger only presses');
  on = false;
  assert.deepEqual(settled(), [0, 0, 0], 'switched off');
  on = true;
  heard.get('deviceorientation')!({ beta: null, gamma: null });
  heard.get('deviceorientation')!({ beta: 50, gamma: 5 });
  assert.deepEqual(settled(), [0, 0, 0], 'as it is held is straight');
  heard.get('deviceorientation')!({ beta: 50, gamma: -85 });
  assert.deepEqual(settled(), [-0.7, 0, 0]);
  page.screen = { orientation: { angle: 90 } };
  heard.get('deviceorientation')!({ beta: 80, gamma: 5 });
  assert.deepEqual(settled(), [0.7, 0, 0], 'a turned phone');
  delete page.screen;
  lean.stop();
  assert.equal(heard.size, 0);
});
