// A made-up car of boxes and cylinders goes through the model step: size, wheels and surface types must come out right.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { faces, model } from './model.mjs';

/** Closed mesh from corner points and quads (each quad counter-clockwise seen from outside). */
const mesh = (points, quads) => ({
  P: Float32Array.from(points.flat()),
  I: Uint16Array.from(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d])),
});
const block = ([x0, x1], [y0, y1], [z0, z1]) =>
  mesh(
    [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y1, z0],
      [x0, y1, z0],
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ],
    [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 4, 7, 3],
      [1, 2, 6, 5],
      [3, 7, 6, 2],
      [0, 1, 5, 4],
    ],
  );
/** A wheel: an n-sided drum along x with the lowest point exactly on the ground. */
function drum(x, z, radius, width, n = 24) {
  const points = [],
    quads = [];
  for (const side of [-width / 2, width / 2])
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      points.push([x + side, radius - radius * Math.cos(a), z + radius * Math.sin(a)]);
    }
  points.push([x - width / 2, radius, z], [x + width / 2, radius, z]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    quads.push([i, n + i, n + j, j], [2 * n, i, j, 2 * n], [2 * n + 1, n + j, n + i, 2 * n + 1]);
  }
  return mesh(points, quads);
}

async function file(dir, parts) {
  const doc = new Document(),
    buffer = doc.createBuffer(),
    scene = doc.createScene(),
    accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  for (const [name, { P, I }] of parts) {
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', P))
      .setIndices(accessor('SCALAR', I))
      .setMaterial(doc.createMaterial(name));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
  }
  const out = path.join(dir, 'car.glb');
  await new NodeIO().write(out, doc);
  return out;
}

test('a model becomes a body and four wheels at real size', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-car-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const glb = await file(dir, [
    ['body', block([-0.9, 0.9], [0.3, 1], [-2, 2])],
    ['window', block([-0.8, 0.8], [1, 1.5], [-1, 1])],
    ...[
      [0.8, 1.3],
      [-0.8, 1.3],
      [0.8, -1.3],
      [-0.8, -1.3],
    ].map(([x, z]) => ['tyre', drum(x, z, 0.32, 0.22)]),
  ]);
  // A quarter longer than drawn: everything scales by 1.25 (the tyres make it 2.275 wide).
  const car = await model(glb, { size: [5, 2.25, 1.875], material: { body: 'paint', window: 'glass' } });

  const close = (a, b, what) => assert.ok(Math.abs(a - b) < 0.02, `${what}: ${a} instead of ${b}`);
  [5, 2.275, 1.875].forEach((v, i) => close(car.size[i], v, `size ${i}`));
  assert.deepEqual(Object.keys(car.wheels), ['fl', 'fr', 'rl', 'rr']);
  for (const [name, wheel] of Object.entries(car.wheels)) {
    close(wheel.r, 0.4, `radius of ${name}`);
    close(wheel.p[0], name[1] === 'l' ? 1 : -1, `x of ${name}`);
    close(wheel.p[2], name[0] === 'f' ? 1.625 : -1.625, `z of ${name}`);
    assert.ok(wheel.mesh.I.length >= 72, `${name} kept its drum`);
  }
  // Number plates are hung by these: the box has no corner near the middle, and the cabin above it is shorter.
  const face = faces(car.mesh);
  [
    [40, 2.5],
    [70, 1.25],
  ].forEach(([band, z]) => {
    close(face[0][band], z, `nose at band ${band}`);
    close(face[1][band], z, `tail at band ${band}`);
  });
  // Alpha of the vertex colour marks paint, the third surface byte marks glass.
  const { C, S, I } = car.mesh,
    corners = [...new Set(I)];
  assert.ok(
    corners.some((v) => C[4 * v + 3] === 255 && !S[4 * v + 2]),
    'painted surface',
  );
  assert.ok(
    corners.some((v) => S[4 * v + 2] === 255 && !C[4 * v + 3]),
    'glass surface',
  );
});
