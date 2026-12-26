// A tiny stand-in for the heavy asset folder, so the browser test runs where the real models do not exist.
// Same file names, formats and mesh names as the real pipelines, boxes instead of models.
import fs from 'node:fs';
import path from 'node:path';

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
  const add = (data: Float32Array | Uint16Array, type: string, size: number, extra: object = {}) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    bytes.copy(padded);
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
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })),
    meshes: primitives.map((p, i) => ({ name: meshes[i].name, primitives: [p] })),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: length }],
  });
  json += ' '.repeat((4 - (Buffer.byteLength(json) % 4)) % 4);
  const head = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer);
  const body = [head(Buffer.byteLength(json), 0x4e4f534a), Buffer.from(json), head(length, 0x004e4942), ...parts];
  const size = 12 + body.reduce((a, b) => a + b.length, 0);
  return Buffer.concat([head(0x46546c67, 2, size), ...body]);
}

/** Uncompressed white 4x4 KTX2 (R8G8B8A8 sRGB), readable without the Basis transcoder. */
function ktx2(): Buffer {
  const side = 4;
  const pixels = Buffer.alloc(side * side * 4, 255);
  const samples = [0, 1, 2, 15 | 16]; // R, G, B, linear alpha
  const dfd = Buffer.alloc(4 + 24 + 16 * samples.length);
  dfd.writeUInt32LE(dfd.length, 0);
  dfd.writeUInt16LE(2, 8); // version
  dfd.writeUInt16LE(dfd.length - 4, 10);
  dfd.set([1, 1, 2, 0, 0, 0, 0, 0, 4], 12); // RGBSDA, BT709, sRGB, straight alpha, 1x1 block, 4 bytes per pixel
  samples.forEach((channel, i) => {
    const at = 28 + i * 16;
    dfd.writeUInt16LE(i * 8, at);
    dfd.set([7, channel], at + 2);
    dfd.writeUInt32LE(255, at + 12);
  });
  const header = Buffer.alloc(80 + 24);
  header.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  [43, 1, side, side, 0, 0, 1, 1, 0].forEach((v, i) => header.writeUInt32LE(v, 12 + i * 4));
  header.writeUInt32LE(header.length, 48);
  header.writeUInt32LE(dfd.length, 52);
  header.writeBigUInt64LE(BigInt(header.length + dfd.length), 80);
  header.writeBigUInt64LE(BigInt(pixels.length), 88);
  header.writeBigUInt64LE(BigInt(pixels.length), 96);
  return Buffer.concat([header, dfd, pixels]);
}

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

const wheels = (w: number, r: number, z: number) => ({
  fl: { p: [w, r, z], tri: 12 },
  fr: { p: [-w, r, z], tri: 12 },
  rl: { p: [w, r, -z], tri: 12 },
  rr: { p: [-w, r, -z], tri: 12 },
});
const CARS = {
  cobalt: { nomi: 'Cobalt', haqiqiy: true, ulush: 3, rang: true, L: 4.48, W: 1.74, H: 1.54, r: 0.32, eni: 0.2 },
  yutong: { nomi: 'Yutong', haqiqiy: true, ulush: 1, rang: false, L: 11.9, W: 2.55, H: 3.2, r: 0.48, eni: 0.3 },
};

export function writeSample(dir: string) {
  const write = (file: string, data: string | Buffer) => {
    const to = path.join(dir, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
  };
  write('city/prototype/scene.json', JSON.stringify(scene()));
  const info: Record<string, object> = {};
  const fleet: Geometry[] = [];
  for (const [kind, c] of Object.entries(CARS)) {
    const side = c.W / 2 - c.eni / 2;
    const axle = c.L * 0.3;
    info[kind] = { ...c, wheel: wheels(side, c.r, axle), uchburchak: [12, 12, 12] };
    const body = (name: string) => box(name, [-c.W / 2, c.r, -c.L / 2], [c.W / 2, c.H, c.L / 2], [0.8, 0.8, 0.8]);
    const wheel = (name: string) => box(name, [-c.eni / 2, -c.r, -c.r], [c.eni / 2, c.r, c.r], [0.1, 0.1, 0.1]);
    for (const lod of [0, 1, 2]) fleet.push(body(`${kind}_${lod}`));
    for (const corner of ['fl', 'fr', 'rl', 'rr']) fleet.push(wheel(`${kind}_${corner}`));
    const hero = glb([body(`${kind}_h`), ...['fl', 'fr', 'rl', 'rr'].map((k) => wheel(`${kind}_h${k}`))]);
    for (const size of ['low', 'high']) write(`cars/hero-${size}-${kind}.glb`, hero);
  }
  write('cars/fleet.json', JSON.stringify(info));
  write('cars/fleet.glb', glb(fleet));
  for (const size of [2048, 4096]) write(`cars/plates-${size}.ktx2`, ktx2());
}
