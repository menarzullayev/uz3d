/** A mesh as a GLB file, quantized and meshopt compressed. */
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import type { Mesh } from './mesh.ts';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

export async function glb(mesh: Mesh): Promise<Uint8Array> {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.ERROR));
  const buffer = doc.createBuffer();
  const data = (
    type: 'SCALAR' | 'VEC2' | 'VEC3',
    array: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>,
  ) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = doc
    .createPrimitive()
    .setAttribute('POSITION', data('VEC3', new Float32Array(mesh.position)))
    .setAttribute('NORMAL', data('VEC3', new Float32Array(mesh.normal)))
    .setIndices(data('SCALAR', new Uint32Array(mesh.index)));
  if (mesh.color.length)
    primitive.setAttribute('COLOR_0', data('VEC3', new Uint8Array(mesh.color)).setNormalized(true));
  if (mesh.uv.length) primitive.setAttribute('TEXCOORD_0', data('VEC2', new Float32Array(mesh.uv)));
  if (mesh.facade.length) primitive.setAttribute('_FACADE', data('SCALAR', new Uint8Array(mesh.facade)));
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(primitive)));
  // 14 bits would be 25 cm on the largest tiles, more than a road lies above its ground.
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16 }));
  return io.writeBinary(doc);
}
