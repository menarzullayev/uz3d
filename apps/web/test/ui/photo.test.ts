import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aperture, back, focus, type Lens, orbit } from '../../src/ui/photo.ts';

const lens: Lens = { round: 0, above: 0, far: 10, fov: 40, blur: 0, hour: 12 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('the camera turns round the car at the asked distance, and rises', () => {
  const car = { x: 5, y: 2, z: -3 };
  near(orbit(car, lens).z, 7);
  near(orbit(car, { ...lens, round: 90 }).x, 15);
  const up = orbit(car, { ...lens, above: 30 });
  near(up.y, 7);
  near(Math.hypot(up.x - car.x, up.y - car.y, up.z - car.z), 10);
});

test('the open lens sees from places spread over its whole disk, none outside it', () => {
  const at = aperture(32);
  assert.equal(at.length, 32);
  const far = at.map(([x, y]) => Math.hypot(x, y));
  assert.ok(Math.max(...far) <= 1 && Math.max(...far) > 0.95);
  // around the middle, not to one side of it
  const middle = at.reduce(([sx, sy], [x, y]) => [sx + x / 32, sy + y / 32], [0, 0]);
  assert.ok(Math.hypot(middle[0]!, middle[1]!) < 0.1);
});

test('an upright screen steps back from the car, and the near side of it is what is sharp', () => {
  assert.equal(back(16 / 9), 7);
  assert.ok(back(390 / 844) > 12 && back(0.1) === 20);
  near(focus({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 12 }).z, 1.2);
  near(focus({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 3 }).z, 0.9);
});
