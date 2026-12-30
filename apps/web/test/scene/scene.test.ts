import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createScene, type Phase } from '../../src/scene/index.ts';
import { frame, isPlace, PLACES, placeOf } from '../../src/scene/places.ts';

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

test('visits go round the places', () => {
  assert.equal(new Set([0, 1, 2].map(placeOf)).size, 3);
  assert.equal(placeOf(3), placeOf(0));
  assert.ok(isPlace('tower') && !isPlace('toString') && !isPlace(null));
});
