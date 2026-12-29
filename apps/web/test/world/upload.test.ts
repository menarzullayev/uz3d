import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createUploads } from '../../src/world/upload.ts';

const tile = (meshes: number) =>
  new THREE.Group().add(...Array.from({ length: meshes }, () => new THREE.Mesh(new THREE.BufferGeometry())));

test('one mesh a frame is drawn empty, and a group is whole and hidden only when all of its meshes were', async () => {
  const uploads = createUploads();
  const groups = [tile(2), tile(1)];
  const done: number[] = [];
  const all = groups.map((g, i) => uploads.add(g).then(() => done.push(i)));
  const meshes = groups.flatMap((g) => g.children as THREE.Mesh[]);
  const drawn = () => meshes.filter((m) => m.visible && m.parent?.visible);
  for (const mesh of meshes) {
    uploads.step();
    assert.deepEqual(drawn(), [mesh]);
    assert.equal(mesh.geometry.drawRange.count, 0);
    assert.equal(mesh.frustumCulled, false);
    await new Promise((r) => setImmediate(r));
  }
  // The first tile's second mesh has been drawn; the second tile waits for one frame more.
  assert.deepEqual(done, [0]);
  uploads.step();
  await Promise.all(all);
  assert.deepEqual(done.sort(), [0, 1]);
  assert.ok(groups.every((g) => !g.visible));
  assert.ok(meshes.every((m) => m.visible && m.frustumCulled && m.geometry.drawRange.count === Infinity));
});

test('where nobody sees a held frame several go at once', async () => {
  const uploads = createUploads();
  const group = tile(5);
  const all = uploads.add(group);
  uploads.step(3);
  assert.equal(group.children.filter((m) => m.visible).length, 3);
  uploads.step(3);
  uploads.step(3);
  await all;
  assert.ok(!group.visible && group.children.every((m) => m.visible));
});

test('a group without meshes is done at once', async () => {
  await createUploads().add(new THREE.Group());
});
