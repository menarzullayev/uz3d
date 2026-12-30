import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { Ctx } from '../../src/engine/feature.ts';
import { PLACES } from '../../src/scene/places.ts';
import type { Fleet } from '../../src/vehicles/fleet.ts';
import { sceneStreet } from '../../src/vehicles/scene-street.ts';

test('while the scene is a still picture its street cars are there and stand', () => {
  const scene = { phase: 'still' };
  let now = 0;
  const ctx = {
    params: new URLSearchParams('scene=tower'),
    stage: { quality: { tier: 'high' }, camera: new THREE.PerspectiveCamera() },
    find: (name: string) => (name === 'scene' ? scene : undefined),
    use: () => () => now,
  };
  const fleet = { kinds: ['cobalt'], info: { cobalt: { width: 1.8, share: 1 } }, own: () => undefined };
  const street = sceneStreet(ctx as unknown as Ctx, fleet as unknown as Fleet)!;
  const { car } = PLACES.tower;
  // a street 30 m to the side of the parked car
  const line = Array.from({ length: 9 }, (_, i) => [30, -150 + i * 37.5]).flat();
  const road = { id: 'a', nodes: ['a', 'b'], line, y: Array(9).fill(0), width: 7, lanes: [2, 0], speed: 50 };
  street.tile('0', car.x, car.z, { roads: [road], signals: [] } as never);
  const run = () => {
    for (let i = 0; i < 60; i++) {
      street.step(1 / 30);
      now += 33;
    }
  };
  run();
  const before = street.cars();
  assert.ok(before.length > 0);
  run();
  assert.deepEqual(
    street.cars().map((c) => [c.x, c.z, c.speed]),
    before.map((c) => [c.x, c.z, 0]),
  );
  scene.phase = 'living';
  run();
  assert.ok(street.cars().every((c, i) => c.speed > 1 && c.z !== before[i].z));
});
