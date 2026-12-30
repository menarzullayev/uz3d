// A made-up car of boxes and cylinders goes through the model step: size, wheels and surface types must come out right.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { DOOR, faces, levels, model, tailLens } from './model.mjs';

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

test('a rear lamp lens is cut into the stop lamp, a white strip and the indicator, on both sides', () => {
  // Ten thin triangles up each lamp, from 0.7 to 1.0 m.
  const P = [],
    I = [];
  for (const x of [-0.7, 0.6])
    for (let i = 0; i < 10; i++) {
      const y = 0.7 + 0.03 * i,
        v = P.length / 3;
      P.push(x, y, -2.1, x + 0.1, y, -2.1, x + 0.05, y + 0.03, -2.1);
      I.push(v, v + 1, v + 2);
    }
  const part = {
    P: Float32Array.from(P),
    N: new Float32Array(P.length),
    C: new Uint8Array(P.length),
    type: 'taillens',
  };
  const out = tailLens([{ part, I, lo: [-0.7, 0.7, -2.1], hi: [0.7, 1, -2.1] }]);
  assert.deepEqual(
    out.map((c) => [c.part.type, c.I.length / 3]),
    [
      ['turn', 6],
      ['lens', 2],
      ['tail', 12],
    ],
  );
  for (const c of out)
    assert.ok(
      c.part.C.some((v) => v > 0),
      `${c.part.type} has a colour`,
    );
});

test('a car with a door keeps it apart, marked in the hero levels, over walls to be seen into', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-door-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const glb = await file(dir, [
    ['body', block([-0.9, 0.9], [0.3, 0.9], [-2, 2])],
    ['door', block([0.9, 0.94], [0.4, 0.95], [-0.2, 0.9])],
    ['door_window', block([0.9, 0.93], [0.95, 1.4], [-0.2, 0.9])],
    ['seat', block([-0.5, 0.5], [0.5, 0.8], [-0.4, 0.2])],
    ...[
      [0.8, 1.3],
      [-0.8, 1.3],
      [0.8, -1.3],
      [-0.8, -1.3],
    ].map(([x, z]) => ['tyre', drum(x, z, 0.32, 0.22)]),
  ]);
  const spec = {
    size: [4, 1.84, 1.4],
    material: { body: 'paint', door: 'paint', door_window: 'glass', seat: 'black' },
    door: { node: 'door' },
  };
  const { open } = await model(glb, spec);
  assert.ok(open.door.I.length && open.lining.I.length && open.body.I.length);
  const [x, front] = open.hinge,
    [, height, rear] = open.handle;
  assert.ok(x > 0.8 && front > rear + 0.5, `hinge ${open.hinge} handle ${open.handle}`);
  const widest = Math.max(...[...open.lining.I].map((v) => Math.abs(open.lining.P[3 * v])));
  assert.ok(widest <= x - 0.1, `the walls stand inside the narrowing sides: ${widest}`);
  assert.ok(height < 0.95 && height > 0.5, `handle below the window: ${height}`);
  const want = { near: 400, wheel: 80, mid: 200, far: 60, heroes: [2000] },
    got = await levels(glb, 'car', spec, want),
    marks = (m) => [...m.I].filter((v) => m.S[4 * v + 3] % 60 === DOOR).length;
  assert.ok(marks(got.heroes[0].body) > 0, 'the hero marks its door');
  assert.equal(marks(got.near.body), 0, 'a street car does not');
  assert.deepEqual(got.door, { hinge: open.hinge, handle: open.handle });
  await assert.rejects(model(glb, { ...spec, door: { node: 'none' } }), /no door/);
});
