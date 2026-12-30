// Builds the whole street fleet from cars.json and the downloaded originals: real size, separate wheels, detail levels, number plates.
// Usage: node build.mjs   ->  <assets>/cars/fleet.glb, fleet-far.glb, vehicles.json, plates-*.png, hero-<tier>-<car>.glb.  ONLY=yutong,man recomputes just these.
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { assetsDir } from '../../tools/home.mjs';
import { fleetFile, heroFile, levels, sourceFile } from './model.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const HERE = import.meta.dirname;
const SPEC = JSON.parse(fs.readFileSync(path.join(HERE, 'cars.json'), 'utf8'));
/** The shared texture is GRID x GRID cells of CELL pixels; the last cell holds the number plates and is white elsewhere. */
const CELL = 1024,
  GRID = 4,
  FREE = [GRID - 1, GRID - 1],
  /** Triangles of a street car: near body, one wheel, mid and far. */
  LOD = [8200, 2400, 420],
  WHEEL = 700,
  /** Triangles of the player's car: computer, phone. */
  HERO = [60000, 18000],
  /** Plate cells of 341 x 74 pixels, 3 columns of 13; the last one holds the taxi sign. */
  PLATE = [341, 74],
  COLS = 3,
  SIGN = 38,
  keys = Object.keys(SPEC);
if (keys.length > SIGN) throw new Error('no room for more number plates');
const clamp = (v, a, b) => Math.min(Math.max(v, a), b),
  spot = (i) => ({ left: (i % COLS) * PLATE[0], top: Math.floor(i / COLS) * PLATE[1] }),
  uvAt = (i, x, y) => {
    const p = spot(i);
    return [2 + (p.left + (x ? PLATE[0] - 1.5 : 1.5)) / CELL, (p.top + (y ? 1.5 : PLATE[1] - 1.5)) / CELL];
  },
  plates = keys.map((_, i) => {
    const L = 'ABCDEFHKLMNOPRSTUVXYZ',
      n = ((i * 7919 + 137) % 900) + 100,
      l = (k) => L[(i * 31 + k * 17 + 5) % L.length];
    return `01|${l(0)}|${n}|${l(1)}${l(2)}`;
  });
const plateSvg = (t) => {
  const [reg, a, n, bc] = t.split('|');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="341" height="74" viewBox="0 0 512 112" preserveAspectRatio="none"><rect width="512" height="112" fill="#111"/><rect x="4" y="4" width="504" height="104" rx="9" fill="#f7f7f4"/><g font-family="Arial" font-weight="700" fill="#111"><text x="58" y="82" font-size="74" text-anchor="middle">${reg}</text><rect x="110" y="6" width="5" height="100"/><text x="286" y="82" font-size="74" text-anchor="middle">${a} ${n} ${bc}</text><text x="478" y="92" font-size="28" text-anchor="middle">UZ</text></g><rect x="460" y="22" width="36" height="12" fill="#1a9fd0"/><rect x="460" y="34" width="36" height="12" fill="#fff" stroke="#ce1126" stroke-width="1.5"/><rect x="460" y="46" width="36" height="12" fill="#1eb53a"/></svg>`;
};

/** Adds the front and back plate (and the taxi sign) to a body mesh. Their uv points into the free cell, marked by u >= 2. */
function addPlates(m, at, height, heights, face, sign) {
  const P = [...m.P],
    N = [...m.N],
    T = new Array((m.P.length / 3) * 2).fill(0),
    I = [...m.I],
    quad = (i, halfWidth, halfHeight, y, z, dir) => {
      const b = P.length / 3;
      for (const [x, h] of [
        [-halfWidth, -halfHeight],
        [halfWidth, -halfHeight],
        [halfWidth, halfHeight],
        [-halfWidth, halfHeight],
      ]) {
        P.push(x * dir, y + h, z);
        N.push(0, 0, dir);
        T.push(...uvAt(i, x > 0, h > 0));
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
  for (const dir of [1, -1]) {
    const end = dir > 0 ? 0 : 1,
      tip = Math.max(...face[end]),
      reach = (y) => Math.max(...face[end].slice(Math.floor((y - 0.07) / 0.02), Math.ceil((y + 0.07) / 0.02)));
    let y = height * heights[end];
    // Below a tailgate or an overhang there is nothing at the end of the car: the plate goes up to where there is.
    while (reach(y) < tip - 0.7 && y < height * 0.55) y += 0.02;
    if (reach(y) < tip - 0.7) throw new Error('no surface to hang the number plate on');
    quad(at, 0.26, 0.057, y, (reach(y) + 0.012) * dir, dir);
  }
  if (sign) for (const dir of [1, -1]) quad(SIGN, 0.235, 0.055, sign.y, sign.z[dir > 0 ? 0 : 1], dir);
  return { P: Float32Array.from(P), N: Float32Array.from(N), T: Float32Array.from(T), I: Uint32Array.from(I) };
}

let doc, buf, scene;
const open = () => {
  doc = new Document();
  buf = doc.createBuffer();
  scene = doc.createScene();
};
/** Adds one mesh to the open document. Only plate corners keep their uv, the rest points at a white texel of the free cell. */
const put = (name, m, extras) => {
  const n = m.P.length / 3,
    T = new Uint16Array(n * 2),
    pad = 3 / CELL;
  for (let i = 0; i < n; i++) {
    const plate = m.T?.[2 * i] >= 2,
      [u, v] = plate ? [m.T[2 * i] - 2, m.T[2 * i + 1]] : [0.5, 0.99];
    if (plate) m.C[4 * i + 3] = 0;
    T[2 * i] = ((FREE[0] + clamp(u, pad, 1 - pad)) / GRID) * 65535;
    T[2 * i + 1] = ((FREE[1] + clamp(v, pad, 1 - pad)) / GRID) * 65535;
  }
  const acc = (t, a, norm) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a).setNormalized(!!norm);
  scene.addChild(
    doc
      .createNode(name)
      .setExtras(extras ?? {})
      .setMesh(
        doc.createMesh(name).addPrimitive(
          doc
            .createPrimitive()
            .setAttribute('POSITION', acc('VEC3', m.P))
            .setAttribute('NORMAL', acc('VEC3', m.N))
            .setAttribute('TEXCOORD_0', acc('VEC2', T, true))
            .setAttribute('COLOR_0', acc('VEC4', m.C, true))
            .setAttribute('_SURF', acc('VEC4', m.S, true))
            .setIndices(acc('SCALAR', n > 65535 ? m.I : Uint16Array.from(m.I))),
        ),
      ),
  );
  return m.I.length / 3;
};

const info = {},
  heroes = [];
/** Puts one car into the fleet file and the manifest; its player versions are kept for their own files. */
async function add(at, k) {
  const spec = SPEC[k],
    m = await jobs.get(k),
    [length, , height] = m.size,
    width = spec.size[1],
    heights = spec.plateHeight ?? (height > 2.5 ? [0.16, 0.16] : [0.25, 0.3]);
  const plated = (b) => {
    const n = b.P.length / 3,
      q = addPlates(b, at, height, heights, m.face, m.sign),
      all = q.P.length / 3,
      C = new Uint8Array(all * 4).fill(255),
      S = new Uint8Array(all * 4);
    C.set(b.C);
    S.set(b.S);
    for (let i = n; i < all; i++) {
      C[4 * i + 3] = 0;
      S[4 * i] = 110;
    }
    return { ...q, C, S };
  };
  const wheels = {},
    counts = [put(`${k}_0`, plated(m.near.body))];
  for (const [c, w] of Object.entries(m.near.wheels))
    wheels[c] = { at: m.at[c].p.map((v) => +v.toFixed(3)), triangles: put(`${k}_${c}`, w) };
  counts.push(put(`${k}_1`, m.mid), put(`${k}_2`, m.far));
  if (counts.some((c) => c < 150) || wheels.fl.triangles < 60)
    throw new Error(`${k}: a detail level came out empty ${counts} ${wheels.fl.triangles}`);
  const fine = m.heroes.map((l) => ({ body: plated(l.body), wheels: l.wheels }));
  heroes.push({ k, far: m.far, levels: fine, door: m.door });
  info[k] = {
    name: spec.name,
    share: spec.share,
    paintable: spec.paintable,
    // Its rear lamps light as they are drawn; its glass shows a saloon.
    lamps: spec.lamps,
    cabin: spec.cabin,
    length: +length.toFixed(2),
    width,
    height: +height.toFixed(2),
    wheelRadius: +m.at.fl.r.toFixed(3),
    wheels,
    triangles: counts,
  };
  const player = heroes
    .at(-1)
    .levels.map((l) => (l.body.I.length + Object.values(l.wheels).reduce((a, w) => a + w.I.length, 0)) / 3);
  console.log(
    `Progress: ${at + 1}/${keys.length} | ${k} ${m.before} -> ${counts.join('/')}, wheel ${wheels.fl.triangles}, player ${player.join(' or ')}, ${m.seconds.toFixed(1)} s`,
  );
}

const source = (k) => sourceFile(SPEC[k].from ?? k),
  missing = keys.filter((k) => !fs.existsSync(source(k)));
if (missing.length) throw new Error(`no source model: ${missing}`);
const jobs = new Map(
  keys.map((k) => [
    k,
    levels(source(k), k, SPEC[k], { near: LOD[0], wheel: WHEEL, mid: LOD[1], far: LOD[2], heroes: HERO }),
  ]),
);
open();
for (const [at, k] of keys.entries()) await add(at, k);

const free = await sharp({ create: { width: CELL, height: CELL, channels: 3, background: '#fff' } })
  .composite([
    ...plates.map((t, i) => ({ input: Buffer.from(plateSvg(t)), ...spot(i) })),
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="341" height="74"><rect width="341" height="74" fill="#fac412"/><text x="170" y="60" font-family="Arial" font-weight="900" font-size="64" text-anchor="middle" fill="#111">TAKSI</text></svg>',
      ),
      ...spot(SIGN),
    },
  ])
  .ensureAlpha()
  .raw()
  .toBuffer();
const OUT = path.join(assetsDir(), 'cars');
fs.mkdirSync(OUT, { recursive: true });
const full = await sharp({
  create: { width: CELL * GRID, height: CELL * GRID, channels: 4, background: { r: 128, g: 128, b: 128, alpha: 0 } },
})
  .raw()
  .toBuffer();
// The cell is copied by hand: alpha is the paint mask, not transparency.
for (let y = 0; y < CELL; y++)
  free.copy(full, ((FREE[1] * CELL + y) * CELL * GRID + FREE[0] * CELL) * 4, y * CELL * 4, (y + 1) * CELL * 4);
const raw = { raw: { width: CELL * GRID, height: CELL * GRID, channels: 4 } };
await sharp(full, raw)
  .png({ compressionLevel: 3 })
  .toFile(path.join(OUT, fleetFile('plates-4096.png')));
const half = Buffer.alloc(2048 * 2048 * 4);
for (let y = 0; y < 2048; y++)
  for (let x = 0; x < 2048; x++)
    for (let c = 0; c < 4; c++) {
      const o = (2 * y * 4096 + 2 * x) * 4 + c;
      half[(y * 2048 + x) * 4 + c] = (full[o] + full[o + 4] + full[o + 16384] + full[o + 16388]) >> 2;
    }
await sharp(half, { raw: { width: 2048, height: 2048, channels: 4 } })
  .png({ compressionLevel: 3 })
  .toFile(path.join(OUT, fleetFile('plates-2048.png')));

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const save = async (name) => {
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(path.join(OUT, name), doc);
  console.log(name, (fs.statSync(path.join(OUT, name)).size / 1e6).toFixed(2), 'MB');
};
await save(fleetFile('fleet.glb'));
// What the street is drawn with until one drives: every car's far level, its wheels on it, and nothing else.
open();
for (const { k, far } of heroes) put(`${k}_2`, far);
await save(fleetFile('fleet-far.glb'));
fs.writeFileSync(path.join(OUT, fleetFile('vehicles.json')), JSON.stringify(info, null, 1));
// Player versions: one small file per car, loaded only when that car is chosen.
for (const f of fs.readdirSync(OUT)) if (f.startsWith('hero-')) fs.rmSync(path.join(OUT, f));
for (const [n, tag] of ['high', 'low'].entries())
  for (const { k, levels, door } of heroes) {
    open();
    put(`${k}_h`, levels[n].body, door && { door });
    for (const [c, w] of Object.entries(levels[n].wheels)) put(`${k}_h${c}`, w);
    await save(heroFile(tag, k, SPEC[k]));
  }
