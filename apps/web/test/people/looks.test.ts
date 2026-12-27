import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { childShape } from '../../src/people/crowd.ts';
import { isWinter, lookFor } from '../../src/people/looks.ts';

const SEEDS = 1000;

test('no look wears more than two layers, in either season', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    assert.ok(lookFor(seed, undefined, false).layers.length <= 2, `summer seed ${seed}`);
    assert.ok(lookFor(seed, undefined, true).layers.length <= 2, `winter seed ${seed}`);
  }
});

test('summer looks never wear a padded jacket', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const names = lookFor(seed, undefined, false).layers.map((l) => l.name);
    assert.ok(!names.includes('kurtka'), `summer seed ${seed}`);
  }
});

test('more than half of winter looks wear a padded jacket', () => {
  let wearing = 0;
  for (let seed = 0; seed < SEEDS; seed++) {
    if (lookFor(seed, undefined, true).layers.some((l) => l.name === 'kurtka')) wearing++;
  }
  assert.ok(wearing > SEEDS / 2, `only ${wearing} of ${SEEDS} wear kurtka`);
});

test('isWinter follows Tashkent months (UTC+5)', () => {
  // 1 December 00:00 in Tashkent is 30 November 19:00 UTC.
  assert.equal(isWinter(Date.UTC(2027, 10, 30, 19, 0)), true);
  // One minute earlier it is still 30 November in Tashkent.
  assert.equal(isWinter(Date.UTC(2027, 10, 30, 18, 59)), false);
  // 1 March 00:00 in Tashkent is 29 February 19:00 UTC.
  assert.equal(isWinter(Date.UTC(2028, 1, 29, 19, 0)), false);
  assert.equal(isWinter(Date.UTC(2027, 6, 1)), false);
});

/** Vertices as [x, y, z, region, normal’s y]: 1 skin, 2 hair, 5 shoes. */
function mesh(...vertices: number[][]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      vertices.flatMap((v) => v.slice(0, 3)),
      3,
    ),
  );
  const tint = new Uint8Array(vertices.flatMap((v) => [100, 0, 0, v[3] ?? 0]));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      vertices.flatMap((v) => [0, v[4] ?? 0, 0]),
      3,
    ),
  );
  return g;
}

test('a child’s head is larger for its body; hands and sleeves are left as they are', () => {
  // A hand, a cheek, the crown, and the top of a sleeve out at neck height.
  const g = mesh([0.2, 1, 0], [0.1, 1.7, 0.1], [0, 1.75, 0], [0.5, 1.55, 0]);
  const out = childShape(g, 1.75, 'm')!.getAttribute('position');
  assert.deepEqual([out.getX(0), out.getY(0)], [g.getAttribute('position').getX(0), 1]);
  assert.ok(out.getX(1) > 0.125 && out.getY(2) > 1.8);
  assert.deepEqual([out.getX(3), out.getY(3)], [0.5, g.getAttribute('position').getY(3)]);
  assert.equal(childShape(mesh([0.2, 1, 0]), 1.75, 'm'), undefined);
});

test('a boy has no beard, and keeps the hair on his head', () => {
  // The chin, the top of the head in front, the nape.
  const g = mesh([0, 1.55, 0.09, 2], [0, 1.72, 0.08, 2], [0, 1.55, -0.09, 2]);
  const tint = childShape(g, 1.75, 'm')!.getAttribute('tint');
  assert.deepEqual(
    [0, 1, 2].map((i) => Math.round(tint.getW(i) * 255)),
    [1, 2, 2],
  );
  assert.equal(Math.round(g.getAttribute('tint').getW(0) * 255), 2, 'the grown man keeps his');
});

test('a girl is straight in front', () => {
  // The waist, the chest, and the back behind it.
  const g = mesh([0, 1.1, 0.1], [0.08, 1.3, 0.13], [0.08, 1.3, -0.13]);
  const out = childShape(g, 1.75, 'f')!.getAttribute('position');
  assert.deepEqual(
    [out.getZ(1), out.getZ(2)],
    [g.getAttribute('position').getZ(0), g.getAttribute('position').getZ(2)],
  );
  assert.equal(childShape(g, 1.75, 'm'), undefined);
});

test('a girl’s shoes are flat', () => {
  // The tip of the thin heel on both feet and its top, the arch seen from below and from the side, the rim, a toe.
  const g = mesh(
    [0.14, 0, -0.07, 5, -1],
    [-0.14, 0, -0.07, 5, -1],
    [0.16, 0.035, -0.07, 5, -0.3],
    [0.15, 0.1, -0.04, 5, -0.8],
    [0.15, 0.1, -0.04, 5, 0],
    [0.15, 0.11, -0.1, 5, 0],
    [0.15, 0.02, 0.1, 5, 0.9],
  );
  const out = childShape(g, 1.75, 'f')!.getAttribute('position');
  const before = g.getAttribute('position');
  // Both copies of the arch's vertex come down, or the shoe would tear.
  assert.deepEqual([out.getY(2), out.getY(3), out.getY(4)], [0, 0, 0]);
  // The thin heel's two sides move apart, on both feet alike.
  assert.ok(out.getX(2) - out.getX(0) > 0.04, 'broader');
  assert.ok(Math.abs(out.getX(0) + out.getX(1)) < 1e-6, 'both feet');
  for (const i of [5, 6]) assert.deepEqual([out.getX(i), out.getY(i)], [before.getX(i), before.getY(i)]);
  assert.equal(childShape(g, 1.75, 'm'), undefined, 'a boy keeps his shoes');
});
