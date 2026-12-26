// Builds the whole street fleet from cars.json and the downloaded originals: real size, separate wheels, detail levels, number plates.
// Usage: node build.mjs   ->  <assets>/cars/fleet.glb, fleet.json, plates-*.png, hero-<tier>-<car>.glb.  ONLY=yutong,man recomputes just these.
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { assetsDir } from '../../tools/home.mjs';
import { levels, sourceFile } from './real.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const HERE = import.meta.dirname;
const SPEC = JSON.parse(fs.readFileSync(path.join(HERE, 'cars.json'), 'utf8'));
const CELL = 1024,
  GRID = 4,
  LOD = [8200, 2400, 420],
  WHEEL = 700,
  keys = Object.keys(SPEC);
if (keys.length > 38) throw new Error('no room for more number plates');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS),
  median = (a) => {
    a.sort((p, q) => p - q);
    return a[a.length >> 1];
  },
  clamp = (v, a, b) => Math.min(Math.max(v, a), b);

/** One indexed mesh in metres: x right-left, y up from the ground, z forward. */
async function read(k) {
  const doc = await io.read(path.join(HERE, 'manba', k, k + '.glb')),
    P = [],
    N = [],
    T = [],
    I = [];
  for (const n of doc.getRoot().listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    const W = n.getWorldMatrix();
    for (const p of m.listPrimitives()) {
      const a = p.getAttribute('POSITION'),
        b = p.getAttribute('NORMAL'),
        c = p.getAttribute('TEXCOORD_0'),
        base = P.length / 3,
        v = [],
        idx = p.getIndices();
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, v);
        P.push(
          W[0] * v[0] + W[4] * v[1] + W[8] * v[2] + W[12],
          W[1] * v[0] + W[5] * v[1] + W[9] * v[2] + W[13],
          W[2] * v[0] + W[6] * v[1] + W[10] * v[2] + W[14],
        );
        b.getElement(i, v);
        N.push(...v);
        c.getElement(i, v);
        T.push(v[0], v[1]);
      }
      for (let i = 0; i < idx.getCount(); i++) I.push(base + idx.getScalar(i));
    }
  }
  const mat = doc.getRoot().listMaterials()[0],
    img = Buffer.from(mat.getBaseColorTexture().getImage());
  return { P: Float32Array.from(P), N: Float32Array.from(N), T: Float32Array.from(T), I: Uint32Array.from(I), img };
}
/** Finds the four wheels from where the tyres touch the ground, then measures their radius from the lower half of the circle. */
function wheels(m, size, known) {
  const n = m.P.length / 3,
    out = [];
  for (const [name, sx, sz] of [
    ['fl', 1, 1],
    ['fr', -1, 1],
    ['rl', 1, -1],
    ['rr', -1, -1],
  ]) {
    const pts = [];
    for (let i = 0; i < n; i++) if (m.P[3 * i] * sx > size.W * 0.2 && m.P[3 * i + 2] * sz > size.L * 0.08) pts.push(i);
    const floor = Math.min(...pts.map((i) => m.P[3 * i + 1])),
      low = pts.filter((i) => m.P[3 * i + 1] < floor + size.H * 0.02),
      z = median(low.map((i) => m.P[3 * i + 2])),
      xs = low.map((i) => m.P[3 * i] * sx).sort((a, b) => a - b),
      outer = xs[Math.floor(xs.length * 0.98)];
    // For a point on the rim at height y, z offset e: R = (e2 + y2) / 2y. The largest offsets at each height lie on the tyre.
    const rs = [];
    for (let b = 0; b < 8; b++) {
      const y0 = size.H * (0.03 + b * 0.012),
        row = pts.filter((i) => {
          const y = m.P[3 * i + 1] - floor;
          return (
            y > y0 &&
            y < y0 + size.H * 0.012 &&
            m.P[3 * i] * sx > outer - 0.16 &&
            Math.abs(m.P[3 * i + 2] - z) < size.L * 0.13
          );
        });
      for (const s of [-1, 1]) {
        const e = Math.max(0, ...row.map((i) => (m.P[3 * i + 2] - z) * s)),
          y = (y0 + size.H * 0.006) / size.sy;
        if (e > 0) rs.push((e * e + y * y) / (2 * y));
      }
    }
    out.push({ name, sx, floor, x: outer * sx, z, r: known ?? median(rs) });
  }
  // Both sides are the same car: average each axle.
  for (const [a, b] of [
    [0, 1],
    [2, 3],
  ]) {
    const r = (out[a].r + out[b].r) / 2,
      z = (out[a].z + out[b].z) / 2,
      x = (Math.abs(out[a].x) + Math.abs(out[b].x)) / 2;
    for (const o of [out[a], out[b]]) {
      o.r = r;
      o.z = z;
      o.x = x * o.sx;
    }
  }
  return out;
}
/** Draws every triangle into texture space: for each pixel its height (share of the car) and whether it belongs to a wheel or to a sloped windscreen. */
function surface(m, size, of, S) {
  const up = new Float32Array(S * S).fill(-1),
    wheel = new Uint8Array(S * S),
    screen = new Uint8Array(S * S);
  for (let i = 0; i < m.I.length; i += 3) {
    const t = [m.I[i], m.I[i + 1], m.I[i + 2]],
      x = t.map((v) => m.T[2 * v] * S),
      y = t.map((v) => m.T[2 * v + 1] * S),
      h = t.map((v) => m.P[3 * v + 1] / size.H),
      w = +t.every((v) => of[v] >= 0),
      n = [0, 1, 2].map((a) => t.reduce((q, v) => q + m.N[3 * v + a], 0) / 3),
      g = +(n[1] > 0.32 && n[1] < (h[0] + h[1] + h[2] > 2.7 ? 0.74 : 0.86) && Math.abs(n[2]) > 0.42),
      D = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2]);
    if (!D) continue;
    for (let py = Math.max(0, Math.floor(Math.min(...y)) - 1); py <= Math.min(S - 1, Math.max(...y) + 1); py++)
      for (let px = Math.max(0, Math.floor(Math.min(...x)) - 1); px <= Math.min(S - 1, Math.max(...x) + 1); px++) {
        const a = ((y[1] - y[2]) * (px + 0.5 - x[2]) + (x[2] - x[1]) * (py + 0.5 - y[2])) / D,
          b = ((y[2] - y[0]) * (px + 0.5 - x[2]) + (x[0] - x[2]) * (py + 0.5 - y[2])) / D,
          c = 1 - a - b,
          slack = -0.15;
        if (a < slack || b < slack || c < slack) continue;
        const o = py * S + px,
          inside = a >= 0 && b >= 0 && c >= 0;
        if (!inside && up[o] >= 0) continue;
        up[o] = a * h[0] + b * h[1] + c * h[2];
        wheel[o] = w;
        screen[o] = +(g && up[o] > (n[2] < 0 ? 0.75 : 0.63) && up[o] < 0.955);
      }
  }
  return { up, wheel, screen };
}
/** Reads the door colour, rewrites the paint as white with a mask in alpha (one car, any colour) and darkens the windows. */
async function paint(m, size, on, of) {
  const S = 1024,
    data = await sharp(m.img).resize(S, S, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer(),
    out = Buffer.alloc(S * S * 4),
    px = (u, v) => 3 * (clamp(Math.floor(v * S), 0, S - 1) * S + clamp(Math.floor(u * S), 0, S - 1)),
    { up, wheel, screen } = surface(m, size, of, S);
  const door = [[], [], []];
  for (let i = 0; i < m.P.length / 3; i++) {
    const y = m.P[3 * i + 1] / size.H,
      z = m.P[3 * i + 2] / size.L;
    if (Math.abs(m.N[3 * i]) > 0.75 && y > 0.36 && y < 0.56 && Math.abs(z) < 0.22) {
      const o = px(m.T[2 * i], m.T[2 * i + 1]);
      for (let c = 0; c < 3; c++) door[c].push(data[o + c]);
    }
  }
  const C = door.map(median),
    lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2],
    LC = lum(C),
    chroma = (c) => {
      const l = lum(c) + 6;
      return [(c[0] + 6) / l, (c[2] + 6) / l];
    },
    CC = chroma(C),
    grey = Math.hypot(CC[0] - 1, CC[1] - 1),
    colourful = grey > 0.16;
  for (let i = 0; i < S * S; i++) {
    const p = [data[3 * i], data[3 * i + 1], data[3 * i + 2]],
      l = lum(p),
      q = chroma(p),
      toGrey = Math.hypot(q[0] - 1, q[1] - 1),
      high = clamp((up[i] - 0.52) / 0.06, 0, 1);
    let a = 0,
      k = 1;
    if (on && !wheel[i]) {
      const d = Math.hypot(q[0] - CC[0], q[1] - CC[1]),
        along = ((q[0] - 1) * (CC[0] - 1) + (q[1] - 1) * (CC[1] - 1)) / (grey * grey),
        near = colourful ? clamp((along - 0.16) / 0.14, 0, 1) : clamp((0.2 - d) / 0.08, 0, 1),
        floor = colourful ? 0.2 : 0.5 + 0.3 * high;
      a = near * clamp((l / LC - floor) / 0.1, 0, 1);
      if (screen[i]) a *= colourful ? 1 : 0.0;
    }
    // Windows: neutral, darker than the paint, above the door line.
    if (!wheel[i] && high > 0 && toGrey < 0.3) {
      const g = high * (1 - a) * (screen[i] || (on && colourful) ? 1 : clamp(((on ? 0.8 * LC : 180) - l) / 30, 0, 1)),
        dark = Math.min(1, 46 / (l + 1));
      k = 1 - (1 - dark) * 0.9 * g;
    }
    const g = clamp(l / LC, 0, 1.2) * 188;
    for (let c = 0; c < 3; c++) out[4 * i + c] = clamp((p[c] * (1 - a) + g * a) * k, 0, 255);
    out[4 * i + 3] = Math.round(a * 255);
  }
  return { rgba: out, S, C };
}
const sample = (tex, u, v) => {
  const S = tex.S,
    x = clamp(Math.floor(u * S), 0, S - 1),
    y = clamp(Math.floor(v * S), 0, S - 1),
    o = 4 * (y * S + x);
  return [tex.rgba[o], tex.rgba[o + 1], tex.rgba[o + 2], tex.rgba[o + 3]];
};
/** Uzbek number plates, drawn once into the free cell of the shared texture: 3 columns of 13, the last row stays white. The last place holds the taxi sign. */
const PLATE = [341, 74],
  COLS = 3,
  SIGN = 38,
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
/** Adds the front and back plate to a car mesh; uv points into the free cell, marked by values above 1. */
function addPlates(m, size, at, high = size.H > 2.5 ? [0.16, 0.16] : [0.25, 0.3], face, sign) {
  const P = [...m.P],
    N = [...m.N],
    T = [...m.T],
    I = [...m.I];
  for (const dir of [1, -1]) {
    const y = size.H * high[dir > 0 ? 0 : 1],
      near = face
        ? face[dir > 0 ? 0 : 1]
            .slice(Math.floor((y - 0.07) / 0.02), Math.ceil((y + 0.07) / 0.02))
            .filter((v) => v > -1e8)
        : [];
    if (!face)
      for (let i = 0; i < m.P.length / 3; i++)
        if (Math.abs(m.P[3 * i]) < 0.22 && Math.abs(m.P[3 * i + 1] - y) < 0.1) near.push(m.P[3 * i + 2] * dir);
    if (!near.length) throw new Error('raqam uchun joy topilmadi');
    const z = Math.max(...near) + 0.012,
      b = P.length / 3;
    for (const [x, h] of [
      [-0.26, -0.057],
      [0.26, -0.057],
      [0.26, 0.057],
      [-0.26, 0.057],
    ]) {
      P.push(x * dir, y + h, z * dir);
      N.push(0, 0, dir);
      T.push(...uvAt(at, x > 0, h > 0));
    }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  if (sign)
    for (const dir of [1, -1]) {
      const b = P.length / 3;
      for (const [x, h] of [
        [-0.235, -0.055],
        [0.235, -0.055],
        [0.235, 0.055],
        [-0.235, 0.055],
      ]) {
        P.push(x * dir, sign.y + h, sign.z[dir > 0 ? 0 : 1]);
        N.push(0, 0, dir);
        T.push(...uvAt(SIGN, x > 0, h > 0));
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  return { P: Float32Array.from(P), N: Float32Array.from(N), T: Float32Array.from(T), I: Uint32Array.from(I) };
}
let doc, buf, scene;
const open = () => {
  doc = new Document();
  buf = doc.createBuffer();
  scene = doc.createScene();
};
open();
const white = [(GRID * GRID - 1) % GRID, GRID - 1],
  atlas = [],
  info = {};
const put = (name, m, cell) => {
  const n = m.P.length / 3,
    T = new Uint16Array(n * 2),
    C = m.C ?? new Uint8Array(n * 4).fill(255),
    pad = 3 / CELL;
  for (let i = 0; i < n; i++) {
    const plate = m.T[2 * i] >= 2,
      [u, v] = m.C && !plate ? [0.5, 0.99] : [m.T[2 * i] - (plate ? 2 : 0), m.T[2 * i + 1]],
      [cx, cy] = m.C || plate ? white : cell;
    if (plate) C[4 * i + 3] = 0;
    T[2 * i] = ((cx + clamp(u, pad, 1 - pad)) / GRID) * 65535;
    T[2 * i + 1] = ((cy + clamp(v, pad, 1 - pad)) / GRID) * 65535;
  }
  const acc = (t, a, norm) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a).setNormalized(!!norm);
  scene.addChild(
    doc.createNode(name).setMesh(
      doc.createMesh(name).addPrimitive(
        doc
          .createPrimitive()
          .setAttribute('POSITION', acc('VEC3', m.P))
          .setAttribute('NORMAL', acc('VEC3', m.N))
          .setAttribute('TEXCOORD_0', acc('VEC2', T, true))
          .setAttribute('COLOR_0', acc('VEC4', C, true))
          .setAttribute(
            '_SURF',
            acc('VEC4', m.S ?? new Uint8Array(n * 4).map((_, i) => (i % 4 === 0 ? 150 : i % 4 === 3 ? 255 : 0)), true),
          )
          .setIndices(acc('SCALAR', n > 65535 ? m.I : Uint16Array.from(m.I))),
      ),
    ),
  );
  return m.I.length / 3;
};
/** A real model: no texture, colour and surface type per vertex. Heavy player versions are kept for their own files. */
const HERO = [+(process.argv[2] ?? 60000), +(process.argv[3] ?? 18000)],
  heroes = [];
async function realCar(at, k) {
  const spec = SPEC[k],
    m = await jobs.get(k),
    size = { L: m.size[0], W: spec.olcham[1], H: m.size[2] },
    W = m.at,
    plain = (b) => ({ ...b, T: Float32Array.from({ length: (b.P.length / 3) * 2 }, (_, i) => (i % 2 ? 0.99 : 0.5)) });
  const plated = (b) => {
    const n = b.P.length / 3,
      q = addPlates(plain(b), size, at, spec.raqam, m.face, m.sign),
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
  const wheel = {},
    counts = [put(`${k}_0`, plated(m.near.body), white)];
  for (const [c, w] of Object.entries(m.near.wheels))
    wheel[c] = { p: W[c].p.map((v) => +v.toFixed(3)), tri: put(`${k}_${c}`, plain(w), white) };
  counts.push(put(`${k}_1`, plain(m.mid), white), put(`${k}_2`, plain(m.far), white));
  if (counts.some((c) => c < 150) || wheel.fl.tri < 60)
    throw new Error(`${k}: daraja bo'shab qoldi ${counts} ${wheel.fl.tri}`);
  heroes.push({
    k,
    levels: m.heroes.map((l) => ({
      body: plated(l.body),
      wheels: Object.fromEntries(Object.entries(l.wheels).map(([c, w]) => [c, plain(w)])),
    })),
  });
  info[k] = {
    nomi: spec.nomi,
    haqiqiy: true,
    ulush: spec.ulush,
    rang: spec.rang,
    L: +size.L.toFixed(2),
    W: size.W,
    H: +size.H.toFixed(2),
    r: +W.fl.r.toFixed(3),
    eni: 0.2,
    wheel,
    uchburchak: counts,
  };
  console.log(
    `Progress: ${at + 1}/${keys.length} | ${k} HAQIQIY ${m.before} -> ${counts.join('/')}, g'ildirak ${wheel.fl.tri}, o'yinchi ${heroes
      .at(-1)
      .levels.map((l) => (l.body.I.length + Object.values(l.wheels).reduce((a, w) => a + w.I.length, 0)) / 3)
      .join(' yoki ')}, ${m.seconds.toFixed(1)} s`,
  );
}
const source = (k) => sourceFile(SPEC[k].asos ?? k),
  missing = keys.filter((k) => !fs.existsSync(source(k)));
if (missing.length) throw new Error(`no source model: ${missing}`);
const jobs = new Map(
  keys.map((k) => [
    k,
    levels(source(k), k, SPEC[k], { near: LOD[0], wheel: WHEEL, mid: LOD[1], far: LOD[2], heroes: HERO }),
  ]),
);
const t0 = performance.now();
for (const [at, k] of keys.entries()) {
  await realCar(at, k);
}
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
atlas.push({
  input: free,
  raw: { width: CELL, height: CELL, channels: 4 },
  left: white[0] * CELL,
  top: white[1] * CELL,
});
const OUT = path.join(assetsDir(), 'cars');
fs.mkdirSync(OUT, { recursive: true });
const full = await sharp({
  create: { width: CELL * GRID, height: CELL * GRID, channels: 4, background: { r: 128, g: 128, b: 128, alpha: 0 } },
})
  .raw()
  .toBuffer();
// The cells are copied by hand: alpha is the paint mask, not transparency.
for (const a of atlas)
  for (let y = 0; y < CELL; y++)
    a.input.copy(full, ((a.top + y) * CELL * GRID + a.left) * 4, y * CELL * 4, (y + 1) * CELL * 4);
const raw = { raw: { width: CELL * GRID, height: CELL * GRID, channels: 4 } };
await sharp(full, raw).png({ compressionLevel: 3 }).toFile(path.join(OUT, 'plates-4096.png'));
const half = Buffer.alloc(2048 * 2048 * 4);
for (let y = 0; y < 2048; y++)
  for (let x = 0; x < 2048; x++)
    for (let c = 0; c < 4; c++) {
      const o = (2 * y * 4096 + 2 * x) * 4 + c;
      half[(y * 2048 + x) * 4 + c] = (full[o] + full[o + 4] + full[o + 16384] + full[o + 16388]) >> 2;
    }
await sharp(half, { raw: { width: 2048, height: 2048, channels: 4 } })
  .png({ compressionLevel: 3 })
  .toFile(path.join(OUT, 'plates-2048.png'));
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const save = async (name) => {
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await io.write(path.join(OUT, name), doc);
  console.log(name, (fs.statSync(path.join(OUT, name)).size / 1e6).toFixed(2), 'MB');
};
await save('fleet.glb');
fs.writeFileSync(path.join(OUT, 'fleet.json'), JSON.stringify(info, null, 1));
// Player versions: one small file per car, loaded only when that car is chosen.
for (const f of fs.readdirSync(OUT)) if (f.startsWith('hero-')) fs.rmSync(path.join(OUT, f));
for (const [n, tag] of ['high', 'low'].entries())
  for (const { k, levels } of heroes) {
    open();
    put(`${k}_h`, levels[n].body, white);
    for (const [c, w] of Object.entries(levels[n].wheels)) put(`${k}_h${c}`, w, white);
    await save(`hero-${tag}-${k}.glb`);
  }
