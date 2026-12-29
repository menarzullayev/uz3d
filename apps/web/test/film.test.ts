import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { tiles } from '../src/film/girih.ts';
import { clear } from '../src/film/index.ts';
import { type Car, cuts, fall, flight, round, SIGHTS, sightFor, type Take } from '../src/film/path.ts';

const [eye, aim, before] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/** Near Chorsu, in the middle of nowhere, and in the east of the city; each looking four ways. */
const CARS: Car[] = [
  [-3072, -14, -838],
  [9000, 0, 9000],
  [-300, 5, 300],
].flatMap(([x, y, z]) => [0, 1.6, 3.1, -1.6].map((yaw) => ({ x, y, z, yaw })));
const WAYS: Record<string, (car: Car) => Take[]> = {
  flight,
  fall,
  cuts,
  round: (car) => round(car, { x: car.x + 5, y: car.y + 1.4, z: car.z - 2 }),
};

test('every film ends close behind the car and looks where it does', () => {
  for (const [name, way] of Object.entries(WAYS))
    for (const car of CARS) {
      const takes = way(car);
      takes.at(-1)!.at(1, eye, aim);
      const [s, c] = [Math.sin(car.yaw), Math.cos(car.yaw)];
      const [dx, dz] = [eye.x - car.x, eye.z - car.z];
      assert.ok(dx * s + dz * c < -5 && Math.hypot(dx, dz) < 12, `${name}: stands ${dx.toFixed(1)}, ${dz.toFixed(1)}`);
      assert.ok(eye.y > car.y + 2 && eye.y < car.y + 6, name);
      const look = aim.clone().sub(eye).setY(0).normalize();
      assert.ok(look.x * s + look.z * c > 0.95, `${name} looks along the street`);
    }
});

test('no camera jumps within a take, stands still, or goes under the ground', () => {
  for (const [name, way] of Object.entries(WAYS))
    for (const car of CARS)
      for (const take of way(car)) {
        const steps = take.seconds * 60;
        for (let i = 0; i <= steps; i++) {
          take.at(i / steps, eye, aim);
          assert.ok(eye.y > car.y - 40 && eye.toArray().every(Number.isFinite), name);
          assert.ok(eye.distanceTo(aim) > 1, `${name} looks at itself`);
          // The fall is meant to be fast: a part of the height left, not metres.
          const most = Math.max(12, (eye.y - car.y) * 0.06);
          if (i) assert.ok(eye.distanceTo(before) < most, `${name}: ${eye.distanceTo(before).toFixed(1)} m in a frame`);
          before.copy(eye);
        }
      }
});

test('the sight on the way is the nearest one that is not next door', () => {
  assert.equal(sightFor({ x: -3500, y: -16, z: -1200, yaw: 0 }), SIGHTS.chorsu);
  assert.notEqual(sightFor({ ...SIGHTS.chorsu, yaw: 0 }), SIGHTS.chorsu);
  assert.equal(sightFor({ x: 9000, y: 0, z: 9000, yaw: 0 }), undefined);
});

test('stars and crosses fill the wall without a gap and without lying over each other', () => {
  const area = (p: [number, number][]) =>
    Math.abs(p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length][1] - y * p[(i + 1) % p.length][0], 0)) / 2;
  const { star, cross } = tiles();
  // Both together are one square of the wall, 2 by 2.
  assert.ok(Math.abs(area(star) + area(cross) - 4) < 1e-9, `${area(star)} and ${area(cross)}`);
});

test('the film waits for the age question and for the line, but not for ever for a silent server', () => {
  assert.equal(clear('connecting', false, 1000), false);
  assert.equal(clear('connecting', false, 9000), true);
  assert.equal(clear('connecting', true, 9000), false);
  assert.equal(clear('in', true, 0), false);
  for (const line of ['in', 'off', undefined]) assert.equal(clear(line, false, 0), true);
});
