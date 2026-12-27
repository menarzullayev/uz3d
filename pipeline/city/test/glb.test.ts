import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { glb } from '../src/glb.ts';
import { Mesh } from '../src/mesh.ts';

test('separate triangles stay in the order they were added: the client paints the flat areas so', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const mesh = new Mesh();
  // Scattered triangles, each with its number as its colour: an optimiser might want to group the near ones.
  for (let i = 0; i < 1000; i++) {
    const [x, z] = [(i * 137) % 251, (i * 71) % 241];
    mesh.face(
      [
        [x, 0, z],
        [x + 9, 0, z],
        [x + 9, 0, z + 9],
      ],
      [0, 1, 0],
      [i % 256, i >> 8, 0],
    );
  }
  const doc = await io.readBinary(await glb(mesh));
  const primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const colour = primitive.getAttribute('COLOR_0')?.getArray();
  const index = primitive.getIndices()?.getArray();
  assert.ok(colour && index);
  const size = colour.length / (mesh.position.length / 3);
  const numbers: number[] = [];
  for (let i = 0; i < index.length; i += 3) numbers.push(colour[index[i] * size] + 256 * colour[index[i] * size + 1]);
  assert.deepEqual(
    numbers,
    Array.from({ length: 1000 }, (_, i) => i),
  );
});
