// Team art's wedding instruments (pipeline/assets/make/instrument.mjs) as plain triangles for build.py, which reads no
// compressed GLB: `node instruments.mjs <aktivlar> <out.json>`. Their mouthpiece (the doira's centre) is at the origin
// and they point along +z.
import { readFile, writeFile } from 'node:fs/promises';

// By path, as atlas.mjs: the packages export only to `import`, which looks from this folder and would not find them.
const from_ = new URL('../assets/node_modules/', import.meta.url);
const { NodeIO } = await import(new URL('@gltf-transform/core/dist/index.js', from_));
const { ALL_EXTENSIONS } = await import(new URL('@gltf-transform/extensions/dist/index.js', from_));
const { MeshoptDecoder } = await import(new URL('meshoptimizer/index.js', from_));
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const [aktivlar, to] = process.argv.slice(2);
/** A point or, with `w` 0, a direction through a node's column-major matrix. */
const through = (m, [x, y, z], w) => [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * w);

/** Triangles as corners of [x, y, z, nx, ny, nz, r, g, b], colours as stored (linear). */
async function corners(file) {
  const out = [];
  for (const node of (await io.read(file)).getRoot().listNodes())
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const matrix = node.getWorldMatrix();
      const [position, normal, colour] = ['POSITION', 'NORMAL', 'COLOR_0'].map((name) => primitive.getAttribute(name));
      const indices = primitive.getIndices();
      const count = indices ? indices.getCount() : position.getCount();
      const triangle = [];
      for (let i = 0; i < count; i++) {
        const v = indices ? indices.getScalar(i) : i;
        const n = through(matrix, normal.getElement(v, []), 0);
        const long = Math.hypot(...n) || 1;
        triangle.push([
          ...through(matrix, position.getElement(v, []), 1),
          ...n.map((a) => a / long),
          ...colour.getElement(v, []).slice(0, 3),
        ]);
        if (triangle.length === 3) out.push(triangle.splice(0));
      }
    }
  return out;
}

const all = {};
for (const name of ['karnay', 'surnay', 'doira']) {
  // Where art's files are now is in the registry: their names change with every new make.
  const { files } = JSON.parse(await readFile(new URL(`../../assets/registry/prop-${name}.json`, import.meta.url)));
  all[name] = await Promise.all([0, 1].map((level) => corners(`${aktivlar}/${files.low[level].path}`)));
}
await writeFile(to, JSON.stringify(all));
