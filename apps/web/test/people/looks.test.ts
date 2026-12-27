import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bigHeaded } from '../../src/people/crowd.ts';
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

test('a child’s head is larger for its body; what has nothing above the neck is left as it is', () => {
  const g = new THREE.BufferGeometry();
  // A hand, a cheek, the crown, and the top of a sleeve out at neck height.
  g.setAttribute('position', new THREE.Float32BufferAttribute([0.2, 1, 0, 0.1, 1.7, 0.1, 0, 1.75, 0, 0.5, 1.55, 0], 3));
  const out = bigHeaded(g, 1.75)!.getAttribute('position');
  assert.deepEqual([out.getX(0), out.getY(0)], [g.getAttribute('position').getX(0), 1]);
  assert.ok(out.getX(1) > 0.125 && out.getY(2) > 1.8);
  assert.deepEqual([out.getX(3), out.getY(3)], [0.5, g.getAttribute('position').getY(3)]);
  g.setAttribute('position', new THREE.Float32BufferAttribute([0.2, 1, 0], 3));
  assert.equal(bigHeaded(g, 1.75), undefined);
});
