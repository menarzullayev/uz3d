import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createStreet, heads, KINDS, type Lamp, lampsOf, nearest, post } from '../../src/landmarks/lamps.ts';

const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;

test('a post of the weak phone has fewer than 60 triangles and a part that shines', () => {
  const low = post('road', true);
  assert.ok(triangles(low) < 60, `${triangles(low)}`);
  assert.ok(low.getAttribute('glow').array.includes(1) && low.getAttribute('glow').array.includes(0));
  for (const shape of ['road', 'park'] as const) assert.ok(triangles(post(shape, false)) < 300);
});

test('a tile file gives its lamps in city metres, the arm along the normal', () => {
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([10, 2, 20], 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0], 3));
  const points = new THREE.Points(geometry);
  points.name = 'lamp-road';
  const other = new THREE.Points(geometry);
  other.name = 'bench';
  const root = new THREE.Group().add(points, other);
  assert.deepEqual(lampsOf(root, 256, -512), [{ kind: 'lamp-road', x: 266, y: 2, z: -492, yaw: Math.PI / 2 }]);
});

test('on the weak phone every lamp there is takes two draw calls, and by day one', () => {
  const dark = { value: 1 };
  const street = createStreet(true, new THREE.MeshBasicMaterial(), dark, 250);
  const at = (kind: Lamp['kind'], x: number): Lamp => ({ kind, x, y: 0, z: 0, yaw: 0 });
  const lamps = [at('lamp-road', 1), at('lamp-park', 2), at('lamp-avenue', 3), at('lamp-road', 400)];
  street.fill(nearest(lamps, 0, 0, 150, 250));
  const drawn = () => street.group.children.filter((m) => m.visible).length;
  assert.equal(street.group.children.length, 2);
  assert.equal(drawn(), 2);
  // The one 400 m away is not there; the avenue lamp has two arms and two patches of light.
  assert.equal(street.pool.count, 4);
  dark.value = 0;
  street.night();
  assert.equal(drawn(), 1);
});

test('only the nearest lamps are taken when there are too many', () => {
  const lamps = [30, 10, 20].map((x): Lamp => ({ kind: 'lamp-road', x, y: 0, z: 0, yaw: 0 }));
  assert.deepEqual(
    nearest(lamps, 0, 0, 150, 2).map((l) => l.x),
    [10, 20],
  );
});

test("core gets a head for every arm, at the arm's end and the lamp's height", () => {
  const [east, west, park] = heads([
    { kind: 'lamp-avenue', x: 10, y: 2, z: 5, yaw: Math.PI / 2 },
    { kind: 'lamp-park', x: 0, y: -1, z: 0, yaw: 1 },
  ]);
  const at = (h: { x: number; y: number; z: number }) => [h.x, h.y, h.z].map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(at(east), [12.07, 12.1, 5]);
  assert.deepEqual(at(west), [7.93, 12.1, 5]);
  assert.deepEqual(at(park), [0, 2.6, 0]);
  assert.equal(park.power, KINDS['lamp-park'].power);
  assert.ok(park.reach < east.reach);
});

test('above the weak phone no patch is painted: core lights the ground', () => {
  const street = createStreet(false, new THREE.MeshBasicMaterial(), { value: 1 }, 10);
  street.fill([{ kind: 'lamp-road', x: 0, y: 0, z: 0, yaw: 0 }]);
  street.night();
  assert.equal(street.pool.visible, false);
});
