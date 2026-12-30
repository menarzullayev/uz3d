import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createDirector } from '../../src/engine/director.ts';
import { createCtx } from '../../src/engine/feature.ts';
import scene, { BOARDING, createScene, FLYING, type Phase } from '../../src/scene/index.ts';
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

/** The feature with everything it leans on, and the page's listeners, counted. */
function started(address: string) {
  const heard = new Map<string, Set<(e: unknown) => void>>();
  const page = globalThis as unknown as Record<string, unknown>;
  page.addEventListener = (kind: string, f: () => void) => heard.set(kind, (heard.get(kind) ?? new Set()).add(f));
  page.removeEventListener = (kind: string, f: () => void) => heard.get(kind)?.delete(f);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
  const ctx = createCtx({ camera } as never, new URLSearchParams(address));
  const director = createDirector(camera, { classList: { add() {}, remove() {} } as never });
  ctx.provide('director', director);
  const [told, placed]: [Phase[], unknown[]] = [[], []];
  ctx.on('scene:phase', ({ phase }) => told.push(phase));
  ctx.on('net:place', (p) => placed.push(p));
  scene.start(ctx);
  ctx.emit('ready', undefined);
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
  return { ctx, camera, director, told, placed, listening, press, run };
}

test('the car is put at the place once there is a line, and nothing that comes late is waited for', () => {
  // The listeners of `net:place` ask for the line; `startAll` refuses to start a game that waits for a late feature.
  assert.deepEqual(scene.after, ['net']);
});

test('a visit without a scene is left alone', () => {
  for (const address of ['', '?scene=nowhere']) {
    const s = started(address);
    assert.deepEqual([s.told, s.placed, s.listening(), s.director.busy], [[], [], 0, false]);
    assert.equal(s.ctx.use('scene').phase, 'driving');
  }
});

test('a press takes the scene from the living picture to the wheel, and everything is given back', () => {
  const s = started('?scene=tower&debug');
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

test('for a visitor a press alone does not board: the page asks first', () => {
  const s = started('?scene=tower');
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

test('whoever takes the camera ends the scene', () => {
  const s = started('?scene=chorsu');
  s.director.take(() => true);
  assert.deepEqual([s.told, s.listening()], [['living', 'driving'], 0]);
});

test('visits go round the places', () => {
  assert.equal(new Set([0, 1, 2].map(placeOf)).size, 3);
  assert.equal(placeOf(3), placeOf(0));
  assert.ok(isPlace('tower') && !isPlace('toString') && !isPlace(null));
});
