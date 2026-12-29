import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { nearby, standsOf } from '../../src/world/stands.ts';

const points = (name: string, at: number[], facing: number[]) => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(facing, 3));
  const out = new THREE.Points(geometry);
  out.name = name;
  return out;
};

test('the props of a tile are read beside its lamps, and the nearest of each kind are chosen', () => {
  const root = new THREE.Group();
  root.add(points('lamp-road', [1, 0, 1], [0, 0, 1]), points('prop-atm', [10, 2, 20, 30, 2, 20], [1, 0, 0, 0, 0, 1]));
  const stands = standsOf(root, 256, 512);
  assert.deepEqual(
    stands.map((s) => [s.code, s.x, s.y, s.z, s.yaw]),
    [
      ['prop-atm', 266, 2, 532, Math.PI / 2],
      ['prop-atm', 286, 2, 532, 0],
    ],
  );
  const near = nearby(stands, 290, 532, 10).get('prop-atm')!;
  assert.deepEqual(
    near.map(([d]) => d),
    [4],
  );
  // No more of a kind than are drawn at once, the nearest first.
  const many = Array.from({ length: 40 }, (_, i) => ({ code: 'prop-atm', x: 40 - i, y: 0, z: 0, yaw: 0 }));
  const kept = nearby(many, 0, 0, 100).get('prop-atm')!;
  assert.equal(kept.length, 24);
  assert.equal(kept[0][0], 1);
  const rows = many.map((s) => ({ ...s, code: 'prop-bazaar-row-3', x: s.x % 30 }));
  // A computer draws a bazaar fuller than a weak phone does.
  assert.equal(nearby([...rows, ...rows], 0, 0, 100).get('prop-bazaar-row-3')!.length, 80);
  assert.equal(nearby([...rows, ...rows], 0, 0, 100, true).get('prop-bazaar-row-3')!.length, 40);
});
