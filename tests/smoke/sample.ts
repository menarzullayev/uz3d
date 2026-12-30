// A tiny stand-in for the heavy asset folder, so the browser test runs where the real models do not exist.
// Same file names, formats, compression and mesh names as the real pipelines, boxes instead of models.
import fs from 'node:fs';
import path from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';
import { peopleSample } from '../../pipeline/people/sample.ts';

type V3 = [number, number, number];
interface Geometry {
  name: string;
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  surf: number[];
  index: number[];
}

/** One box from two opposite corners. */
function box(name: string, a: V3, b: V3, rgb: V3): Geometry {
  const g: Geometry = { name, position: [], normal: [], uv: [], color: [], surf: [], index: [] };
  const corner = (i: number) => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]];
  // Corner numbers of the six faces, counter-clockwise seen from outside.
  const faces: [V3, number[]][] = [
    [
      [1, 0, 0],
      [5, 1, 3, 7],
    ],
    [
      [-1, 0, 0],
      [0, 4, 6, 2],
    ],
    [
      [0, 1, 0],
      [6, 7, 3, 2],
    ],
    [
      [0, -1, 0],
      [0, 1, 5, 4],
    ],
    [
      [0, 0, 1],
      [4, 5, 7, 6],
    ],
    [
      [0, 0, -1],
      [1, 0, 2, 3],
    ],
  ];
  for (const [n, corners] of faces) {
    const base = g.position.length / 3;
    for (const c of corners) {
      g.position.push(...corner(c));
      g.normal.push(...n);
      g.uv.push(0.5, 0.5);
      g.color.push(...rgb, 1);
      g.surf.push(0.5, 0, 0, 0);
    }
    g.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return g;
}

function glb(meshes: Geometry[]): Buffer {
  const parts: Buffer[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let length = 0;
  let unpacked = 0;
  const align = (n: number) => Math.ceil(n / 4) * 4;
  const add = (data: Float32Array | Uint16Array, type: string, size: number, extra: object = {}) => {
    const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const count = data.length / size;
    const byteStride = data.BYTES_PER_ELEMENT * size;
    const mode = data instanceof Uint16Array ? 'TRIANGLES' : 'ATTRIBUTES';
    const packed = MeshoptEncoder.encodeGltfBuffer(raw, count, byteStride, mode);
    const ext = { buffer: 0, byteOffset: length, byteLength: packed.length, byteStride, count, mode };
    views.push({
      buffer: 1,
      byteOffset: unpacked,
      byteLength: raw.length,
      extensions: { EXT_meshopt_compression: ext },
    });
    unpacked += align(raw.length);
    const padded = Buffer.alloc(align(packed.length));
    padded.set(packed);
    parts.push(padded);
    length += padded.length;
    accessors.push({
      bufferView: views.length - 1,
      componentType: data instanceof Uint16Array ? 5123 : 5126,
      count: data.length / size,
      type,
      ...extra,
    });
    return accessors.length - 1;
  };
  const primitives = meshes.map((m) => {
    const min = [0, 1, 2].map((k) => Math.min(...m.position.filter((_, i) => i % 3 === k)));
    const max = [0, 1, 2].map((k) => Math.max(...m.position.filter((_, i) => i % 3 === k)));
    return {
      attributes: {
        POSITION: add(new Float32Array(m.position), 'VEC3', 3, { min, max }),
        NORMAL: add(new Float32Array(m.normal), 'VEC3', 3),
        TEXCOORD_0: add(new Float32Array(m.uv), 'VEC2', 2),
        COLOR_0: add(new Float32Array(m.color), 'VEC4', 4),
        _SURF: add(new Float32Array(m.surf), 'VEC4', 4),
      },
      indices: add(new Uint16Array(m.index), 'SCALAR', 1),
    };
  });
  let json = JSON.stringify({
    asset: { version: '2.0' },
    extensionsUsed: ['EXT_meshopt_compression'],
    extensionsRequired: ['EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })),
    meshes: primitives.map((p, i) => ({ name: meshes[i].name, primitives: [p] })),
    accessors,
    bufferViews: views,
    buffers: [
      { byteLength: length },
      { byteLength: unpacked, extensions: { EXT_meshopt_compression: { fallback: true } } },
    ],
  });
  json += ' '.repeat((4 - (Buffer.byteLength(json) % 4)) % 4);
  const head = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer);
  const body = [head(Buffer.byteLength(json), 0x4e4f534a), Buffer.from(json), head(length, 0x004e4942), ...parts];
  const size = 12 + body.reduce((a, b) => a + b.length, 0);
  return Buffer.concat([head(0x46546c67, 2, size), ...body]);
}

/** White 4x4 Basis (ETC1S) texture, made with `toktx --t2 --encode etc1s`, so the game's transcoder really runs. */
const PLATES = Buffer.from(
  'q0tUWCAyMLsNChoKAAAAAAEAAAAEAAAABAAAAAAAAAAAAAAAAQAAAAMAAAABAAAAmAAAACwAAADEAAAAhAAAAEgBAAAAAAAAqAAAAAAAAADyAQAAAAAAAAEAAAAAAAAAAAAAAAAAAADxAQAAAAAAAAEAAAAAAAAAAAAAAAAAAADwAQAAAAAAAAEAAAAAAAAAAAAAAAAAAAAsAAAAAAAAAAIAKACjAQIAAwMAAAgAAAAAAAAAAAA/AAAAAAAAAAAA/////xIAAABLVFhvcmllbnRhdGlvbgByZAAAACcAAABLVFh3cml0ZXIAdG9rdHggdjQuNC4yIC8gbGlia3R4IHY0LjQuMgAAOQAAAEtUWHdyaXRlclNjUGFyYW1zAC0tZW5jb2RlIGV0YzFzIC0tY2xldmVsIDIgLS1xbGV2ZWwgMTgwAAAAAAEAAQAoAAAABQAAACsAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAcAEAAAAAAAAAgKYCAAAAAAAQBIEABMAAAAAAACIAGACAAAAAAAAEVRVVVUFAMFEAAAAAAAA8l8tAJgAAAAAAABACAATAAIAAAAAiAHABAAAAAAAAAIIAAAAAA==',
  'base64',
);

/** Outline rectangle in tenths of a metre: x, z pairs. */
const rect = (x: number, z: number, w: number, l: number) =>
  [x, z, x + w, z, x + w, z + l, x, z + l].map((v) => v * 10);

/** Two long streets joined at the far end and a footway, a few blocks, trees, a park and a pond. */
function scene() {
  const buildings = [];
  for (let z = -780; z <= 750; z += 55)
    for (const x of [-45, 18]) buildings.push([120 + ((z + 180) % 90), [rect(x, z, 24, 30)]]);
  return {
    half: 900,
    buildings,
    // Every area is a list of rings: the outline and its holes.
    green: [[rect(80, -150, 60, 80)]],
    water: [[rect(80, 0, 40, 40)]],
    // width (tenths), footway, polyline
    roads: [
      // Long, so that the 300 cars of the traffic do not stand bumper to bumper.
      [140, false, [0, -8000, 0, 8000]],
      [140, false, [0, 8000, 600, 8000, 600, -8000]],
      [30, true, [-120, -8000, -120, 8000]],
    ],
    trees: [-100, -500, -100, 0, -100, 500, 700, -300, 700, 300],
  };
}

const wheels = (side: number, radius: number, axle: number) => {
  const at = (x: number, z: number) => ({ at: [x, radius, z], triangles: 12 });
  return { fl: at(side, axle), fr: at(-side, axle), rl: at(side, -axle), rr: at(-side, -axle) };
};
/** The fields of one vehicles.json entry that the client reads. */
const CARS = {
  cobalt: { name: 'Cobalt', share: 3, paintable: true, length: 4.48, width: 1.74, height: 1.54, wheelRadius: 0.32 },
  yutong: { name: 'Yutong', share: 1, paintable: false, length: 11.9, width: 2.55, height: 3.2, wheelRadius: 0.48 },
};

export async function writeSample(dir: string) {
  await MeshoptEncoder.ready;
  const write = (file: string, data: string | Buffer) => {
    const to = path.join(dir, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
  };
  write('city/prototype/scene.json', JSON.stringify(scene()));
  const info: Record<string, object> = {};
  const fleet: Geometry[] = [];
  const registry = path.join(import.meta.dirname, '../../assets/registry');
  for (const [kind, c] of Object.entries(CARS)) {
    const [half, r, tyre] = [c.width / 2, c.wheelRadius, 0.2];
    info[kind] = { ...c, wheels: wheels(half - tyre / 2, r, c.length * 0.3), triangles: [12, 12, 12] };
    const body = (name: string) =>
      box(name, [-half, r, -c.length / 2], [half, c.height, c.length / 2], [0.8, 0.8, 0.8]);
    const wheel = (name: string) => box(name, [-tyre / 2, -r, -r], [tyre / 2, r, r], [0.1, 0.1, 0.1]);
    for (const lod of [0, 1, 2]) fleet.push(body(`${kind}_${lod}`));
    for (const corner of ['fl', 'fr', 'rl', 'rr']) fleet.push(wheel(`${kind}_${corner}`));
    const hero = glb([body(`${kind}_h`), ...['fl', 'fr', 'rl', 'rr'].map((k) => wheel(`${kind}_h${k}`))]);
    // as the page asks for them: a rebuilt file gets a new name, which its registry entry has
    const entry = path.join(registry, `car-${kind}.json`);
    const named: string[] = fs.existsSync(entry)
      ? Object.values(JSON.parse(fs.readFileSync(entry, 'utf8')).files as Record<string, { path: string }[]>)
          .flat()
          .map((f) => f.path)
      : ['low', 'high'].map((size) => `cars/hero-${size}-${kind}.glb`);
    for (const file of named) write(file, hero);
  }
  // CI has no built models: a stand-in under every file name the registry gives to landmarks and people.
  for (const name of fs.readdirSync(registry).filter((f) => /^(lm|person)-/.test(f))) {
    const { files } = JSON.parse(fs.readFileSync(path.join(registry, name), 'utf8'));
    for (const { path: file } of Object.values(files).flat() as { path: string }[]) {
      if (file.endsWith('.ktx2')) write(file, PLATES);
      else if (file.endsWith('.glb'))
        write(
          file,
          name.startsWith('lm-') ? glb([box('model', [-1, 0, -1], [1, 2, 1], [0.7, 0.7, 0.7])]) : peopleSample(),
        );
    }
  }
  const { files } = JSON.parse(fs.readFileSync(path.join(registry, 'car-fleet.json'), 'utf8'));
  for (const { path: file } of Object.values(files).flat() as { path: string }[])
    if (file.endsWith('.json')) write(file, JSON.stringify(info));
    else if (file.endsWith('.ktx2')) write(file, PLATES);
    else write(file, glb(file.includes('far') ? fleet.filter((g) => g.name.endsWith('_2')) : fleet));
}
