// Each vehicle's own registration number, and where it is drawn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPlate, plateFor } from '@uz3d/core/physics/plates';
import * as THREE from 'three';
import { layout, plateSpot } from '../../src/vehicles/plates.ts';

test('a number in the Tashkent form, its own for every vehicle', () => {
  const all = new Set<string>();
  for (let id = 0; id < 20_000; id++) {
    const plate = plateFor(id);
    assert.match(plate, /^01 [A-Z] (?!000)\d{3} [A-Z]{2}$/);
    all.add(plate);
  }
  assert.ok(all.size > 19_950, `${all.size} different`);
  assert.equal(plateFor(7), plateFor(7));
  assert.ok(isPlate(plateFor(7)));
  for (const odd of ['01 a 123 bc', '01 G 123 BC', '01A123BC', '01 A 123 BCD', 'VIP', ''])
    assert.equal(isPlate(odd), false, odd);
});

test('a plate is the empty plate and its eight characters from left to right', () => {
  const quads = layout('01 A 123 BC');
  assert.equal(quads.length, 9);
  assert.equal(quads[0].w, 0.52);
  const xs = quads.slice(1).map((q) => q.x);
  assert.deepEqual(
    xs,
    [...xs].sort((a, b) => a - b),
  );
  assert.ok(xs[0] > -0.26 && xs[7] < 0.26);
});

test('the plates of a model are found by their texture, the roof sign and plain parts are not', () => {
  const corner = (y: number, z: number, u: number, v: number) => ({ p: [0, y, z], uv: [u, v] });
  const corners = [
    corner(0.4, 2.2, 0.76, 0.76),
    corner(0.5, 2.2, 0.8, 0.78),
    corner(0.6, -2.3, 0.76, 0.76),
    corner(0.7, -2.3, 0.8, 0.78),
    // The white texel that everything unpainted points at, the taxi sign on the roof, a painted panel.
    corner(0.4, 2.5, 0.875, 0.9975),
    corner(1.6, 0.2, 0.9, 0.9),
    corner(0.4, 2, 0.3, 0.3),
  ];
  const g = new THREE.BufferGeometry()
    .setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        corners.flatMap((c) => c.p),
        3,
      ),
    )
    .setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        corners.flatMap((c) => c.uv),
        2,
      ),
    );
  const spot = plateSpot(g, 1.5)!;
  for (const [got, want] of [
    [spot.front, 2.2],
    [spot.frontY, 0.45],
    [spot.back, 2.3],
    [spot.backY, 0.65],
  ])
    assert.ok(Math.abs(got - want) < 1e-6, JSON.stringify(spot));
});
