// One real car model (up to a million triangles, one material per part) -> light meshes with a colour, a surface type and
// baked soft shadow per vertex: body and four wheels, several detail levels. Spec keys are described in README.md.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { assetsDir } from '../../tools/home.mjs';

const HERE = import.meta.dirname;
await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;
/** Downloaded originals: <assets>/source/cars/<key>/<key>.glb */
export const sourceFile = (k) => path.join(assetsDir(), 'source/cars', k, `${k}.glb`);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
/** Surface types: colour (sRGB, null = keep the model's own), roughness, metalness, glass, light (0 none, 1 head, 2 tail, 3 turn). */
export const SURFACE = {
  paint: [[243, 243, 243], 0.3, 0, 0, 0],
  glass: [[14, 18, 21], 0.06, 0, 1, 0],
  chrome: [[205, 208, 212], 0.16, 1, 0, 0],
  rim: [[168, 172, 177], 0.34, 0.85, 0, 0],
  tyre: [[21, 21, 23], 0.92, 0, 0, 0],
  black: [[24, 25, 27], 0.62, 0, 0, 0],
  headlight: [[158, 166, 172], 0.07, 0.5, 0, 1],
  tail: [[150, 10, 12], 0.12, 0, 0, 2],
  turn: [[214, 96, 14], 0.14, 0, 0, 3],
  // The white strip of a rear lamp, and the whole lens of one before it is cut into zones (`tailLens`).
  lens: [[206, 210, 214], 0.08, 0.3, 0, 0],
  taillens: [[150, 10, 12], 0.12, 0, 0, 2],
  taxi: [[250, 196, 18], 0.4, 0, 0, 0],
  own: [null, 0.38, 0, 0, 0],
  drop: null,
};
const INSIDE = /salon|interior|painel|bancos|seat|steering|leather|dash|cabin|engine|radiator|amartizator/i;
function guess(name, node, c, alpha, metal, pictured) {
  const s = `${name} ${node}`;
  if (INSIDE.test(s)) return 'drop';
  if (/glass|windshield|window|windscreen/i.test(name) && !/red|orange|light/i.test(name)) return 'glass';
  if (/tire|tyre|shina|rubber/i.test(name)) return 'tyre';
  if (/paint|primary|kuzov|carbody/i.test(name)) return 'paint';
  if (/orange|turn|indicator/i.test(name)) return 'turn';
  if (/rear.*light|tail|red/i.test(name)) return 'tail';
  if (/front.*light|head|lamp/i.test(name)) return 'headlight';
  if (/chrome|xrom|mirror/i.test(name)) return 'chrome';
  if (/rim|disk|alloy|wheel/i.test(name)) return 'rim';
  if (alpha < 0.7) return 'glass';
  if (pictured) return 'own';
  const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  if (c[0] > 0.5 && c[1] < 0.15 && c[2] < 0.15) return 'tail';
  if (l < 0.12) return 'black';
  return metal > 0.8 && l > 0.4 ? 'chrome' : 'own';
}
const srgb = (v) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);

/** A hero file's name; a car whose build changed gets a new number: a file the main branch reads is never rewritten. */
export const heroFile = (tier, k, spec) => `hero-${tier}-${k}${spec.version ? `-${spec.version}` : ''}.glb`;

/** Reads every part, turned so that the car looks along +z, scaled to its real length, standing on the ground. Repeated parts are dropped. */
async function parts(file, spec) {
  const doc = await io.read(file),
    yaw = ((spec.yaw ?? 0) * Math.PI) / 180,
    cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    out = [],
    seen = new Set(),
    pics = new Map();
  let lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9],
    dropped = 0;
  const rules = Object.entries(spec.material ?? {})
    .filter(([k]) => k[0] === '/')
    .map(([k, v]) => [new RegExp(k.slice(1, -1), 'i'), v]);
  for (const n of doc.getRoot().listNodes()) {
    const mesh = n.getMesh();
    if (!mesh) continue;
    const W = n.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const mat = p.getMaterial(),
        name = mat?.getName() ?? '',
        c = mat?.getBaseColorFactor() ?? [1, 1, 1, 1],
        type =
          spec.material?.[`#${n.getName()}`] ??
          spec.material?.[name] ??
          rules.find(([q]) => q.test(name))?.[1] ??
          guess(name, n.getName(), c, c[3], mat?.getMetallicFactor() ?? 0, !!mat?.getBaseColorTexture());
      if (!(type in SURFACE)) throw new Error(`unknown surface type: ${type}`);
      if (type === 'drop') {
        dropped++;
        continue;
      }
      const a = p.getAttribute('POSITION'),
        b = p.getAttribute('NORMAL'),
        uv = p.getAttribute('TEXCOORD_0'),
        cnt = a.getCount(),
        P = new Float32Array(cnt * 3),
        N = new Float32Array(cnt * 3),
        C = new Uint8Array(cnt * 3),
        v = [],
        box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = 0; i < cnt; i++) {
        a.getElement(i, v);
        const x = W[0] * v[0] + W[4] * v[1] + W[8] * v[2] + W[12],
          y = W[1] * v[0] + W[5] * v[1] + W[9] * v[2] + W[13],
          z = W[2] * v[0] + W[6] * v[1] + W[10] * v[2] + W[14],
          q = [x * cy + z * sy, y, z * cy - x * sy];
        for (let k = 0; k < 3; k++) {
          P[3 * i + k] = q[k];
          box[k] = Math.min(box[k], q[k]);
          box[3 + k] = Math.max(box[3 + k], q[k]);
        }
        if (b) {
          b.getElement(i, v);
          const nx = W[0] * v[0] + W[4] * v[1] + W[8] * v[2],
            ny = W[1] * v[0] + W[5] * v[1] + W[9] * v[2],
            nz = W[2] * v[0] + W[6] * v[1] + W[10] * v[2],
            l = Math.hypot(nx, ny, nz) || 1;
          N.set([(nx * cy + nz * sy) / l, ny / l, (nz * cy - nx * sy) / l], 3 * i);
        }
      }
      const src = p.getIndices(),
        I = src ? Uint32Array.from(src.getArray()) : Uint32Array.from({ length: cnt }, (_, i) => i),
        size = Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]),
        key = [type, I.length, ...box.map((q) => Math.round((q / size) * 300))].join();
      if (seen.has(key)) {
        dropped++;
        continue;
      }
      seen.add(key);
      const own = (type === 'paint' && spec.factoryColour) || SURFACE[type][0] || [srgb(c[0]), srgb(c[1]), srgb(c[2])],
        tex = SURFACE[type][0] ? null : mat?.getBaseColorTexture();
      let pic;
      if (tex && uv) {
        pic = pics.get(tex);
        if (!pic)
          pics.set(
            tex,
            (pic = await sharp(Buffer.from(tex.getImage()))
              .resize(1024, 1024, { fit: 'fill', kernel: 'nearest' })
              .removeAlpha()
              .raw()
              .toBuffer()),
          );
      }
      for (let i = 0; i < cnt; i++) {
        if (pic) {
          uv.getElement(i, v);
          const f = (q) => Math.floor((q - Math.floor(q)) * 1023),
            o = 3 * (f(v[1]) * 1024 + f(v[0]));
          C.set([pic[o] * c[0], pic[o + 1] * c[1], pic[o + 2] * c[2]], 3 * i);
        } else C.set(own, 3 * i);
      }
      const cut = pic && spec.pictured?.includes(name);
      let T;
      if (cut) {
        T = new Float32Array(cnt * 2);
        for (let i = 0; i < cnt; i++) {
          uv.getElement(i, v);
          T[2 * i] = v[0];
          T[2 * i + 1] = v[1];
        }
      }
      out.push({ P, N, C, I, type, name, node: n.getName(), box, T, pic: cut ? pic : null, paint: spec.factoryColour });
    }
  }
  // Loose parts left far from the car by the author must not decide its size.
  const vol = (b) => (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]),
    near = [out.reduce((a, p) => (vol(p.box) > vol(a.box) ? p : a))],
    rest = new Set(out.filter((p) => p !== near[0])),
    all = [...near[0].box]; // grow from the biggest part through everything that touches it
  for (let more = true; more; ) {
    more = false;
    const gap = 0.02 * (all[5] - all[2] + all[3] - all[0]);
    for (const p of rest)
      if ([0, 1, 2].every((k) => p.box[k] < all[3 + k] + gap && p.box[3 + k] > all[k] - gap)) {
        near.push(p);
        rest.delete(p);
        for (let k = 0; k < 3; k++) {
          all[k] = Math.min(all[k], p.box[k]);
          all[3 + k] = Math.max(all[3 + k], p.box[3 + k]);
        }
        more = true;
      }
  }
  dropped += rest.size;
  out.length = 0;
  out.push(...near);
  lo = [0, 1, 2].map((k) => Math.min(...near.map((p) => p.box[k])));
  hi = [0, 1, 2].map((k) => Math.max(...near.map((p) => p.box[3 + k])));
  const s = (spec.sourceLength ?? spec.size[0]) / (hi[2] - lo[2]),
    mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  for (const p of out) for (let i = 0; i < p.P.length; i++) p.P[i] = (p.P[i] - mid[i % 3]) * s;
  const list = out.flatMap((p) => (p.pic ? unpaint(p, (hi[1] - lo[1]) * s) : [p]));
  return { list, dropped, size: [hi[2] - lo[2], hi[0] - lo[0], hi[1] - lo[1]].map((v) => v * s) };
}
/** A panel whose windows and paint exist only in its picture is cut into small triangles, and every one goes to paint, glass or its own colour. */
function unpaint(p, height) {
  const step = 0.05;
  const P = [...p.P],
    N = [...p.N],
    T = [...p.T],
    mid = new Map(),
    tris = [];
  const half = (a, b) => {
      const k = a < b ? a * 1e7 + b : b * 1e7 + a;
      let m = mid.get(k);
      if (m === undefined) {
        m = P.length / 3;
        mid.set(k, m);
        for (let c = 0; c < 3; c++) {
          P.push((P[3 * a + c] + P[3 * b + c]) / 2);
          N.push((N[3 * a + c] + N[3 * b + c]) / 2);
        }
        T.push((T[2 * a] + T[2 * b]) / 2, (T[2 * a + 1] + T[2 * b + 1]) / 2);
      }
      return m;
    },
    len = (a, b) => Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]);
  const stack = [];
  for (let i = 0; i < p.I.length; i += 3) stack.push([p.I[i], p.I[i + 1], p.I[i + 2]]);
  while (stack.length) {
    const [a, b, c] = stack.pop(),
      x = len(a, b),
      y = len(b, c),
      z = len(c, a),
      m = Math.max(x, y, z);
    if (m <= step) {
      tris.push([a, b, c]);
      continue;
    }
    if (m === x) {
      const h = half(a, b);
      stack.push([a, h, c], [h, b, c]);
    } else if (m === y) {
      const h = half(b, c);
      stack.push([a, b, h], [a, h, c]);
    } else {
      const h = half(c, a);
      stack.push([a, b, h], [h, b, c]);
    }
  }
  const f = (q) => Math.floor((q - Math.floor(q)) * 1023),
    bins = new Map();
  for (const t of tris) {
    const u = (T[2 * t[0]] + T[2 * t[1]] + T[2 * t[2]]) / 3,
      v = (T[2 * t[0] + 1] + T[2 * t[1] + 1] + T[2 * t[2] + 1]) / 3,
      o = 3 * (f(v) * 1024 + f(u)),
      c = [p.pic[o], p.pic[o + 1], p.pic[o + 2]],
      y = (P[3 * t[0] + 1] + P[3 * t[1] + 1] + P[3 * t[2] + 1]) / 3,
      dark = Math.max(...c) < 60,
      red = c[0] > 40 && c[0] > 1.7 * c[1] && c[0] > 1.7 * c[2],
      type = red ? 'paint' : dark && y > height * 0.34 ? 'glass' : 'own',
      key = type === 'own' ? `own${c.map((q) => q >> 5)}` : type;
    let b = bins.get(key);
    if (!b) bins.set(key, (b = { type, c: type === 'own' ? c : null, I: [] }));
    b.I.push(...t);
  }
  return [...bins.values()].map((b) => {
    const map = new Map(),
      src = [],
      I = Uint32Array.from(b.I, (v) => {
        let k = map.get(v);
        if (k === undefined) {
          k = src.length;
          map.set(v, k);
          src.push(v);
        }
        return k;
      }),
      own = b.c ?? (b.type === 'paint' && p.paint) ?? SURFACE[b.type][0];
    return {
      P: Float32Array.from(src.flatMap((v) => P.slice(3 * v, 3 * v + 3))),
      N: Float32Array.from(src.flatMap((v) => N.slice(3 * v, 3 * v + 3))),
      C: Uint8Array.from({ length: src.length * 3 }, (_, i) => own[i % 3]),
      I,
      type: b.type,
      name: `${p.name}/${b.type}`,
      node: p.node,
      box: p.box,
    };
  });
}
/** Splits a part into pieces that touch each other; wheels inside a bigger part become separate this way. */
function pieces(p) {
  const n = p.P.length / 3,
    map = new Map(),
    id = new Uint32Array(n),
    up = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(p.P[3 * i] * 2e4)},${Math.round(p.P[3 * i + 1] * 2e4)},${Math.round(p.P[3 * i + 2] * 2e4)}`;
    let q = map.get(k);
    if (q === undefined) {
      q = up.length;
      map.set(k, q);
      up.push(q);
    }
    id[i] = q;
  }
  const root = (a) => {
    while (up[a] !== a) a = up[a] = up[up[a]];
    return a;
  };
  for (let i = 0; i < p.I.length; i += 3) {
    const a = root(id[p.I[i]]),
      b = root(id[p.I[i + 1]]),
      c = root(id[p.I[i + 2]]);
    up[b] = a;
    up[root(c)] = a;
  }
  const out = new Map();
  for (let i = 0; i < p.I.length; i += 3) {
    const r = root(id[p.I[i]]);
    let o = out.get(r);
    if (!o) out.set(r, (o = { part: p, I: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }));
    for (let j = 0; j < 3; j++) {
      const v = p.I[i + j];
      o.I.push(v);
      for (let k = 0; k < 3; k++) {
        const q = p.P[3 * v + k];
        if (q < o.lo[k]) o.lo[k] = q;
        if (q > o.hi[k]) o.hi[k] = q;
      }
    }
  }
  return [...out.values()];
}
/** Turns triangles so that neighbours agree, and numbers the groups that agree. */
function agree(I, id, owner) {
  const n = I.length / 3,
    edge = new Map(),
    group = new Int32Array(n).fill(-1),
    N = id.reduce((a, b) => Math.max(a, b), 0) + 1,
    key = (a, b) => (a < b ? a * N + b : b * N + a);
  for (let t = 0; t < n; t++)
    for (let k = 0; k < 3; k++) {
      const a = id[I[3 * t + k]],
        b = id[I[3 * t + ((k + 1) % 3)]];
      if (a === b) continue;
      const q = key(a, b),
        l = edge.get(q);
      if (l) l.push(t);
      else edge.set(q, [t]);
    }
  let count = 0;
  const stack = [];
  for (let s = 0; s < n; s++) {
    if (group[s] >= 0) continue;
    group[s] = count;
    stack.push(s);
    while (stack.length) {
      const t = stack.pop();
      for (let k = 0; k < 3; k++) {
        const a = id[I[3 * t + k]],
          b = id[I[3 * t + ((k + 1) % 3)]];
        if (a === b) continue;
        const l = edge.get(key(a, b));
        if (l.length !== 2) continue;
        const o = l[0] === t ? l[1] : l[0];
        if (group[o] >= 0 || owner[o] !== owner[t]) continue;
        let same = false;
        for (let j = 0; j < 3; j++) if (id[I[3 * o + j]] === a && id[I[3 * o + ((j + 1) % 3)]] === b) same = true;
        if (same) {
          const q = I[3 * o + 1];
          I[3 * o + 1] = I[3 * o + 2];
          I[3 * o + 2] = q;
        }
        group[o] = count;
        stack.push(o);
      }
    }
    count++;
  }
  return { group, count };
}
function findWheels(all, L) {
  const round = all
      .map((c) => ({ c, dy: c.hi[1] - c.lo[1], dz: c.hi[2] - c.lo[2], dx: c.hi[0] - c.lo[0] }))
      .filter(
        ({ c, dx, dy, dz }) =>
          Math.abs(dy - dz) < 0.1 * dz &&
          dz > (L > 5.5 ? 0.62 : 0.11 * L) &&
          dz < (L > 5.5 ? 1.2 : 0.2 * L) &&
          c.lo[1] < 0.07 &&
          dx > 0.06 &&
          dx < (L > 5.5 ? 0.75 : 0.45),
      ),
    out = [];
  for (const [name, sx, sz] of [
    ['fl', 1, 1],
    ['fr', -1, 1],
    ['rl', 1, -1],
    ['rr', -1, -1],
  ]) {
    const mine = round
      .filter(({ c }) => (c.lo[0] + c.hi[0]) * sx > 0 && (c.lo[2] + c.hi[2]) * sz > 0)
      .sort((a, b) => b.dz - a.dz)
      .filter((q, _, l) => q.dz > 0.95 * l[0].dz)
      .sort((a, b) => Math.abs(b.c.lo[0] + b.c.hi[0]) - Math.abs(a.c.lo[0] + a.c.hi[0]))[0];
    if (!mine) throw new Error(`wheel not found: ${name}, candidates ${round.length}`);
    const { c, dz, dy } = mine;
    out.push({
      name,
      sx,
      r: (dz + dy) / 4,
      y: (c.lo[1] + c.hi[1]) / 2,
      z: (c.lo[2] + c.hi[2]) / 2,
      x0: c.lo[0],
      x1: c.hi[0],
    });
  }
  return out;
}
/** Looks at the car from many sides (no perspective, z-buffer). Returns for every triangle how much of it can be seen: 0 = hidden inside, 1 = open. */
function seen(P, tris, views, R, cull = false, top = false) {
  const count = tris.length / 3,
    vis = new Float32Array(count),
    all = new Float32Array(count),
    side = new Float32Array(count),
    Z = new Float32Array(R * R),
    T = top ? new Int32Array(R * R) : null,
    F = top ? new Int8Array(count) : null;
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i++) {
    const k = i % 3;
    if (P[i] < lo[k]) lo[k] = P[i];
    if (P[i] > hi[k]) hi[k] = P[i];
  }
  const mid = lo.map((v, k) => (v + hi[k]) / 2),
    half = Math.hypot(...lo.map((v, k) => hi[k] - v)) / 2,
    sc = R / (2 * half),
    n = P.length / 3,
    X = new Float32Array(n),
    Y = new Float32Array(n),
    D = new Float32Array(n);
  for (let w = 0; w < views; w++) {
    const y = 1 - ((w + 0.5) / views) * 1.3,
      h = Math.sqrt(Math.max(0, 1 - y * y)),
      f = w * 2.399963,
      d = [Math.cos(f) * h, y, Math.sin(f) * h],
      u = Math.abs(d[1]) > 0.98 ? [1, 0, 0] : ((l) => [d[2] / l, 0, -d[0] / l])(Math.hypot(d[0], d[2])),
      t = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < n; i++) {
      const a = P[3 * i] - mid[0],
        b = P[3 * i + 1] - mid[1],
        c = P[3 * i + 2] - mid[2];
      X[i] = (a * u[0] + b * u[1] + c * u[2] + half) * sc;
      Y[i] = (a * t[0] + b * t[1] + c * t[2] + half) * sc;
      D[i] = a * d[0] + b * d[1] + c * d[2];
    }
    Z.fill(-1e9);
    T?.fill(-1);
    for (let pass = 0; pass < (top ? 1 : 2); pass++)
      for (let i = 0; i < count; i++) {
        const a = tris[3 * i],
          b = tris[3 * i + 1],
          c = tris[3 * i + 2],
          x0 = X[a],
          y0 = Y[a],
          x1 = X[b],
          y1 = Y[b],
          x2 = X[c],
          y2 = Y[c],
          A = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (Math.abs(A) < 1e-9) continue;
        const facing = A > 0 ? 1 : -1;
        if (cull && facing < 0) continue;
        if (F) F[i] = facing;
        const inv = 1 / A,
          bx0 = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)),
          bx1 = Math.min(R - 1, Math.floor(Math.max(x0, x1, x2) - 0.5)),
          by0 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)),
          by1 = Math.min(R - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
        let hit = false;
        for (let py = by0; py <= by1; py++)
          for (let px = bx0; px <= bx1; px++) {
            const X0 = px + 0.5,
              Y0 = py + 0.5,
              w1 = ((X0 - x0) * (y2 - y0) - (x2 - x0) * (Y0 - y0)) * inv,
              w2 = ((x1 - x0) * (Y0 - y0) - (X0 - x0) * (y1 - y0)) * inv;
            if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
            hit = true;
            const z = D[a] + w1 * (D[b] - D[a]) + w2 * (D[c] - D[a]),
              o = py * R + px;
            if (!pass) {
              if (z > Z[o]) {
                Z[o] = z;
                if (T) T[o] = i;
              }
            } else {
              all[i]++;
              if (z > Z[o] - (cull ? 0.003 : 0.006)) {
                vis[i]++;
                side[i] += facing;
              }
            }
          }
        if (pass && !hit) {
          const px = Math.min(R - 1, Math.max(0, Math.floor((x0 + x1 + x2) / 3))),
            py = Math.min(R - 1, Math.max(0, Math.floor((y0 + y1 + y2) / 3))),
            z = (D[a] + D[b] + D[c]) / 3;
          all[i] += 0.2;
          if (z > Z[py * R + px] - 0.008) {
            vis[i] += 0.2;
            side[i] += 0.2 * facing;
          }
        }
      }
    if (T) for (const t of T) if (t >= 0) side[t] += F[t]; // only the very front surface may say which side is outside
  }
  return { vis, all, side };
}
/** Largest or smallest value in a square around every pixel. */
function shut(A, R, r, big) {
  let a = A;
  for (const step of [1, R]) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < R; y++)
      for (let x = 0; x < R; x++) {
        const o = y * R + x,
          at = step === 1 ? x : y,
          k1 = Math.min(r, R - 1 - at);
        let v = a[o];
        for (let k = -Math.min(r, at); k <= k1; k++) {
          const q = a[o + k * step];
          if (big ? q > v : q < v) v = q;
        }
        b[o] = v;
      }
    a = b;
  }
  return a;
}
/** A closed skin around the car, carved out of a block by looking at it from many sides, like a sculptor: no holes, no inside. Colours come from what was seen. */
function shell(m, cell) {
  const R = 640,
    dirs = Array.from({ length: 60 }, (_, w) => {
      const y = 1 - ((w + 0.5) / 60) * 1.02,
        h = Math.sqrt(Math.max(0, 1 - y * y)),
        f = w * 2.399963;
      return [Math.cos(f) * h, y, Math.sin(f) * h];
    }).concat([
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
    ]);
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (const v of m.I)
    for (let k = 0; k < 3; k++) {
      const q = m.P[3 * v + k];
      if (q < lo[k]) lo[k] = q;
      if (q > hi[k]) hi[k] = q;
    }
  const mid = lo.map((v, k) => (v + hi[k]) / 2),
    half = Math.hypot(...lo.map((v, k) => hi[k] - v)) / 2,
    sc = R / (2 * half),
    o = lo.map((v) => v - 2.5 * cell),
    D = lo.map((v, k) => Math.ceil((hi[k] - v) / cell) + 6),
    F = new Float32Array(D[0] * D[1] * D[2]).fill(-3 * cell),
    at = (x, y, z) => (z * D[1] + y) * D[0] + x,
    looks = [];
  for (const d of dirs) {
    const u = Math.abs(d[1]) > 0.98 ? [1, 0, 0] : ((l) => [d[2] / l, 0, -d[0] / l])(Math.hypot(d[0], d[2])),
      t = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]],
      Z = new Float32Array(R * R).fill(-1e9),
      T = new Int32Array(R * R).fill(-1),
      B = new Uint8Array(R * R),
      see = (x, y, z) => {
        const a = x - mid[0],
          b = y - mid[1],
          c = z - mid[2];
        return [
          (a * u[0] + b * u[1] + c * u[2] + half) * sc,
          (a * t[0] + b * t[1] + c * t[2] + half) * sc,
          a * d[0] + b * d[1] + c * d[2],
        ];
      };
    looks.push({ d, Z, T, see });
    for (let i = 0; i < m.I.length; i += 3) {
      const [A, B, C] = [0, 1, 2].map((k) => {
          const v = 3 * m.I[i + k];
          return see(m.P[v], m.P[v + 1], m.P[v + 2]);
        }),
        S = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (Math.abs(S) < 1e-9) continue;
      const x1 = Math.min(R - 1, Math.floor(Math.max(A[0], B[0], C[0]))),
        y1 = Math.min(R - 1, Math.floor(Math.max(A[1], B[1], C[1])));
      for (let y = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); y <= y1; y++)
        for (let x = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); x <= x1; x++) {
          const px = x + 0.5,
            py = y + 0.5,
            w1 = ((px - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (py - A[1])) / S,
            w2 = ((B[0] - A[0]) * (py - A[1]) - (px - A[0]) * (B[1] - A[1])) / S;
          if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
          const z = A[2] + w1 * (B[2] - A[2]) + w2 * (C[2] - A[2]),
            q = y * R + x;
          if (z > Z[q]) {
            Z[q] = z;
            T[q] = i / 3;
            B[q] = S < 0 ? 1 : 0;
          }
        }
    }
    for (let q = 0; q < Z.length; q++)
      if (B[q]) {
        Z[q] = 1e9;
        T[q] = -1;
      } // seen through a hole from behind: this view knows nothing here
    const K = shut(shut(Z, R, 3, true), R, 3, false); // gaps narrower than six pixels must not let a view into the car
    for (let z = 0; z < D[2]; z++)
      for (let y = 0; y < D[1]; y++)
        for (let x = 0; x < D[0]; x++) {
          const g = at(x, y, z);
          if (F[g] >= 3 * cell) continue;
          const a = o[0] + x * cell - mid[0],
            b = o[1] + y * cell - mid[1],
            c = o[2] + z * cell - mid[2],
            dep = a * d[0] + b * d[1] + c * d[2],
            px = Math.floor((a * u[0] + b * u[1] + c * u[2] + half) * sc),
            py = Math.floor((a * t[0] + b * t[1] + c * t[2] + half) * sc);
          if (px < 0 || py < 0 || px >= R || py >= R) {
            F[g] = 3 * cell;
            continue;
          }
          const f = Math.min(3 * cell, dep - K[py * R + px]);
          if (f > F[g]) F[g] = f;
        }
  }
  // Surface nets: one vertex in every cell the skin passes through.
  const vert = new Map(),
    P = [],
    N = [],
    I = [];
  for (let z = 0; z < D[2] - 1; z++)
    for (let y = 0; y < D[1] - 1; y++)
      for (let x = 0; x < D[0] - 1; x++) {
        let c = 0,
          p = [0, 0, 0];
        const f = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => F[at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))]);
        for (let e = 0; e < 8; e++)
          for (const b of [1, 2, 4]) {
            if (e & b) continue;
            const a = f[e],
              q = f[e | b];
            if (a < 0 === q < 0) continue;
            const s = a / (a - q);
            c++;
            p[0] += (e & 1) + (b === 1 ? s : 0);
            p[1] += ((e >> 1) & 1) + (b === 2 ? s : 0);
            p[2] += (e >> 2) + (b === 4 ? s : 0);
          }
        if (!c) continue;
        vert.set(at(x, y, z), P.length / 3);
        P.push(o[0] + (x + p[0] / c) * cell, Math.max(0, o[1] + (y + p[1] / c) * cell), o[2] + (z + p[2] / c) * cell);
        N.push(0, 0, 0);
      }
  for (let z = 1; z < D[2] - 1; z++)
    for (let y = 1; y < D[1] - 1; y++)
      for (let x = 1; x < D[0] - 1; x++) {
        const a = F[at(x, y, z)] < 0;
        for (const [b, q] of [
          [
            [1, 0, 0],
            [
              [0, -1, -1],
              [0, 0, -1],
              [0, 0, 0],
              [0, -1, 0],
            ],
          ],
          [
            [0, 1, 0],
            [
              [-1, 0, -1],
              [-1, 0, 0],
              [0, 0, 0],
              [0, 0, -1],
            ],
          ],
          [
            [0, 0, 1],
            [
              [-1, -1, 0],
              [0, -1, 0],
              [0, 0, 0],
              [-1, 0, 0],
            ],
          ],
        ]) {
          if (a === F[at(x + b[0], y + b[1], z + b[2])] < 0) continue;
          const v = q.map((w) => vert.get(at(x + w[0], y + w[1], z + w[2])));
          if (v.some((w) => w === undefined)) continue;
          if (a) I.push(v[0], v[1], v[2], v[0], v[2], v[3]);
          else I.push(v[0], v[2], v[1], v[0], v[3], v[2]);
        }
      }
  // Two gentle smoothing rounds against the stair steps, then normals from the shape itself.
  const nb = Array.from({ length: P.length / 3 }, () => new Set());
  for (let i = 0; i < I.length; i += 3)
    for (let k = 0; k < 3; k++) {
      nb[I[i + k]].add(I[i + ((k + 1) % 3)]);
      nb[I[i + k]].add(I[i + ((k + 2) % 3)]);
    }
  for (const w of [0.5, -0.52, 0.5, -0.52]) {
    const old = P.slice();
    nb.forEach((q, i) => {
      if (!q.size) return;
      for (let k = 0; k < 3; k++) {
        let a = 0;
        for (const j of q) a += old[3 * j + k];
        P[3 * i + k] = Math.max(k === 1 ? 0 : -1e9, old[3 * i + k] + w * (a / q.size - old[3 * i + k]));
      }
    });
  }
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [3 * I[i], 3 * I[i + 1], 3 * I[i + 2]],
      u = [0, 1, 2].map((k) => P[b + k] - P[a + k]),
      v = [0, 1, 2].map((k) => P[c + k] - P[a + k]),
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) N[q + k] += n[k];
  }
  for (let round = 0; round < 2; round++) {
    const old = N.slice();
    nb.forEach((q, i) => {
      for (const j of q) for (let k = 0; k < 3; k++) N[3 * i + k] += old[3 * j + k] * 0.35;
    });
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  const skin = { P: Float32Array.from(P), N: Float32Array.from(N), I: Uint32Array.from(I) };
  const painted = m.C.findIndex((v, i) => i % 4 === 3 && v === 255),
    body = painted < 0 ? undefined : { n: 1, c: [215, 215, 215], v: (painted - 3) / 4 };
  const nv = P.length / 3,
    label = new Int32Array(nv).fill(-1),
    kinds = new Map(),
    sample = [];
  for (let i = 0; i < nv; i++) {
    const votes = new Map(),
      [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    for (const { d, Z, T, see } of looks) {
      const f = N[3 * i] * d[0] + N[3 * i + 1] * d[1] + N[3 * i + 2] * d[2];
      if (f < 0.45) continue;
      const [sx, sy, dep] = see(x, y, z),
        q = Math.floor(sy) * R + Math.floor(sx),
        id = T[q];
      if (id === undefined || id < 0 || Math.abs(dep - Z[q]) > 0.1) continue;
      const v = m.I[3 * id],
        key = `${m.S[4 * v]},${m.S[4 * v + 1]},${m.S[4 * v + 2]},${m.S[4 * v + 3]},${m.C[4 * v + 3]},${m.C[4 * v + 3] ? 0 : m.C[4 * v] >> 5}`;
      let g = kinds.get(key);
      if (g === undefined) {
        kinds.set(key, (g = sample.length));
        sample.push(v);
      }
      votes.set(g, (votes.get(g) ?? 0) + f);
    }
    let top = 0;
    for (const [g, n] of votes)
      if (n > top) {
        top = n;
        label[i] = g;
      }
  }
  for (let round = 0; round < 4; round++) {
    const old = label.slice();
    nb.forEach((q, i) => {
      const n = new Map(old[i] < 0 ? [] : [[old[i], 1.5]]);
      for (const j of q) if (old[j] >= 0) n.set(old[j], (n.get(old[j]) ?? 0) + 1);
      let top = 0;
      for (const [g, c] of n)
        if (c > top) {
          top = c;
          label[i] = g;
        }
    });
  } // lonely specks take the colour around them, unseen spots too
  const look = new Float32Array(nv * 8);
  for (let i = 0; i < nv; i++) {
    const v = label[i] < 0 ? (body?.v ?? 0) : sample[label[i]];
    look.set(
      [
        N[3 * i],
        N[3 * i + 1],
        N[3 * i + 2],
        m.C[4 * v] / 255,
        m.C[4 * v + 1] / 255,
        m.C[4 * v + 2] / 255,
        m.C[4 * v + 3] / 255,
        m.S[4 * v + 2] / 255,
      ],
      8 * i,
    );
  }
  return (tris) => {
    const [J] = MeshoptSimplifier.simplifyWithAttributes(
        skin.I,
        skin.P,
        3,
        look,
        8,
        [0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.25, 0.25],
        null,
        tris * 3,
        1,
        [],
      ),
      out = { P: [], N: [], C: [], S: [], I: [] },
      made = new Map();
    for (let i = 0; i < J.length; i += 3) {
      const t = [J[i], J[i + 1], J[i + 2]],
        mix = tris < 900,
        c = [0, 1, 2].map((k) => (P[3 * t[0] + k] + P[3 * t[1] + k] + P[3 * t[2] + k]) / 3),
        u = [0, 1, 2].map((k) => P[3 * t[1] + k] - P[3 * t[0] + k]),
        w = [0, 1, 2].map((k) => P[3 * t[2] + k] - P[3 * t[0] + k]),
        n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]],
        l = Math.hypot(...n) || 1,
        votes = new Map(); // what was seen here, by the views that looked straightest at it
      const spots = [c, ...t.map((v) => c.map((q, k) => q + 0.55 * (P[3 * v + k] - q)))];
      for (const { d, Z, T, see } of looks) {
        const f = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / l;
        if (f < 0.45) continue;
        for (const spot of spots) {
          const [x, y, z] = see(...spot),
            q = Math.floor(y) * R + Math.floor(x),
            id = T[q];
          if (id === undefined || id < 0 || Math.abs(z - Z[q]) > (mix ? 0.2 : 0.08)) continue;
          const v = m.I[3 * id],
            key = `${m.S[4 * v]},${m.S[4 * v + 1]},${m.S[4 * v + 2]},${m.S[4 * v + 3]},${m.C[4 * v + 3]}`,
            g = votes.get(key) ?? { n: 0, c: [0, 0, 0], v };
          g.n += f;
          for (let k = 0; k < 3; k++) g.c[k] += f * m.C[4 * v + k];
          votes.set(key, g);
        }
      }
      const all = [...votes.values()].sort((a, b) => b.n - a.n),
        best = all[0] ?? (c[1] > 0.3 ? body : undefined),
        sum = all.reduce((a, g) => a + g.n, 0),
        avg = (f) => Math.round(all.reduce((a, g) => a + f(g), 0) / sum);
      let C = best ? best.c.map((q) => Math.round(q / best.n)) : [22, 23, 25],
        S = best ? [...m.S.subarray(4 * best.v, 4 * best.v + 4)] : [170, 0, 0, 0],
        paint = best ? m.C[4 * best.v + 3] : 0;
      if (mix && all.length > 1) {
        C = [0, 1, 2].map((k) => avg((g) => g.c[k]));
        S = [avg((g) => g.n * m.S[4 * g.v]), avg((g) => g.n * m.S[4 * g.v + 1]), avg((g) => g.n * m.S[4 * g.v + 2]), 0];
        paint = avg((g) => g.n * m.C[4 * g.v + 3]);
      }
      const tag = `${C},${S},${paint}`;
      for (const v of t) {
        const key = `${v}|${tag}`;
        let k = made.get(key);
        if (k === undefined) {
          k = out.P.length / 3;
          made.set(key, k);
          for (let a = 0; a < 3; a++) {
            out.P.push(P[3 * v + a]);
            out.N.push(N[3 * v + a]);
          }
          out.C.push(...C, paint);
          out.S.push(...S);
        }
        out.I.push(k);
      }
    }
    return {
      P: Float32Array.from(out.P),
      N: Float32Array.from(out.N),
      C: Uint8Array.from(out.C),
      S: Uint8Array.from(out.S),
      I: Uint32Array.from(out.I),
    };
  };
}
/** The pieces' points and triangles in one, with each triangle's piece. */
function gather(list) {
  let ni = 0;
  for (const c of list) ni += c.I.length;
  const used = new Map(),
    P = [],
    N = [],
    C = [],
    S = [],
    I = new Uint32Array(ni),
    owner = new Uint32Array(ni / 3);
  let at = 0;
  for (const [which, c] of list.entries()) {
    let m = used.get(c.part);
    if (!m) used.set(c.part, (m = new Map()));
    const s = SURFACE[c.part.type],
      paint = c.part.type === 'paint' ? 255 : 0;
    for (const v of c.I) {
      let k = m.get(v);
      if (k === undefined) {
        k = P.length / 3;
        m.set(v, k);
        for (let a = 0; a < 3; a++) {
          P.push(c.part.P[3 * v + a]);
          N.push(c.part.N[3 * v + a]);
        }
        C.push(c.part.C[3 * v], c.part.C[3 * v + 1], c.part.C[3 * v + 2], paint);
        S.push(s[1] * 255, s[2] * 255, s[3] * 255, s[4] * 60);
      }
      if (at % 3 === 0) owner[at / 3] = which;
      I[at++] = k;
    }
  }
  return { P, N, C, S, I, owner, ni };
}
/**
 * Pieces as they are, unlit by any view: each triangle turned the way its normals point, the colour times `dark`. For
 * what is seen only when a door is open, where the views of `bake` would find little and turn it the wrong way.
 */
export function join(list, dark = 1) {
  const { P, N, C, S, I } = gather(list);
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [3 * I[i], 3 * I[i + 1], 3 * I[i + 2]],
      u = [0, 1, 2].map((k) => P[b + k] - P[a + k]),
      v = [0, 1, 2].map((k) => P[c + k] - P[a + k]),
      face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (face.reduce((q, f, k) => q + f * (N[a + k] + N[b + k] + N[c + k]), 0) < 0)
      [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
  }
  return {
    P: Float32Array.from(P),
    N: Float32Array.from(N),
    C: Uint8Array.from(C, (q, i) => (i % 4 === 3 ? q : Math.round(q * dark))),
    S: Uint8Array.from(S),
    I,
  };
}
/** Meshes one after another in one, each moved by its own offset. */
function merge(list) {
  const P = [],
    N = [],
    C = [],
    S = [],
    I = [];
  for (const [b, o = [0, 0, 0]] of list) {
    const base = P.length / 3;
    for (let i = 0; i < b.P.length; i++) P.push(b.P[i] + o[i % 3]);
    for (const v of b.N) N.push(v);
    for (const v of b.C) C.push(v);
    for (const v of b.S) S.push(v);
    for (const v of b.I) I.push(v + base);
  }
  return {
    P: Float32Array.from(P),
    N: Float32Array.from(N),
    C: Uint8Array.from(C),
    S: Uint8Array.from(S),
    I: Uint32Array.from(I),
  };
}
/**
 * The mark of a door's points in `_surf`'s fourth number, which holds 60 times the light: the fleet's shader swings what
 * bears it round the hinge (vehicles/fleet.ts). Small enough that the light still reads as it did.
 */
export const DOOR = 20;
const marked = (m) => ({ ...m, S: Uint8Array.from(m.S, (q, i) => (i % 4 === 3 && q <= 180 ? q + DOOR : q)) });
/**
 * Where a left door turns and where it is taken hold of, in the car's frame: the hinge's x and z at its front edge, the
 * handle below the window at its rear. Read below the window, where no mirror stands out.
 */
function hingeOf(pieces) {
  const at = (type) =>
    pieces
      .filter((c) => !type || c.part.type === type)
      .flatMap((c) => c.I.map((v) => c.part.P.slice(3 * v, 3 * v + 3)));
  const all = at(),
    sill = Math.min(...at('glass').map((p) => p[1])),
    low = all.filter((p) => p[1] < sill - 0.1),
    out = Math.max(...low.map((p) => p[0])),
    front = Math.max(...low.map((p) => p[2])),
    rear = Math.min(...low.map((p) => p[2]));
  return {
    floor: Math.min(...low.map((p) => p[1])),
    sill,
    hinge: [out - 0.04, front - 0.03].map((v) => +v.toFixed(3)),
    handle: [out, sill - 0.08, rear + 0.17].map((v) => +v.toFixed(3)),
  };
}
/**
 * Thin dark walls inside the cabin: the body's own faces look outwards only, so through an open door the road and the
 * sky would show where its floor, far side and roof are. The windows above the sill stay open.
 */
function lining({ floor, sill, hinge: [x, front] }, height) {
  const w = x - 0.03,
    rear = -1.15,
    wall = (...q) => box('black', ...q, [52, 48, 45]);
  return [
    wall(-w, floor, rear, w, floor + 0.02, front),
    wall(-w, floor, rear, -w + 0.02, sill, front),
    wall(-w, floor, rear, w, sill, rear + 0.02),
    wall(-w, floor, front, w, sill, front + 0.02),
    wall(-0.5, height - 0.17, -0.55, 0.5, height - 0.16, 0.15),
  ];
}
/** Joins pieces into one mesh, drops what nobody can see, bakes the soft shadow into the colour. */
function bake(list, views, R, keep) {
  const { P, N, C, S, I, owner, ni } = gather(list);
  // Mirrored parts come inside out: first every connected piece is turned to the side it is mostly seen from, then only faces that look outwards count.
  // This also removes the inner skin of bodies modelled with thickness.
  const pos = Float32Array.from(P),
    n = P.length / 3,
    weld = new Map(),
    id = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[3 * i] * 2e3)},${Math.round(P[3 * i + 1] * 2e3)},${Math.round(P[3 * i + 2] * 2e3)}`;
    let q = weld.get(k);
    if (q === undefined) weld.set(k, (q = weld.size));
    id[i] = q;
  }
  const { group, count } = agree(I, id, owner),
    turn = new Float32Array(count),
    first = seen(pos, I, 20, Math.round(R * 0.6), false, true).side;
  for (let t = 0; t < first.length; t++) turn[group[t]] += first[t];
  for (let t = 0; t < first.length; t++)
    if (turn[group[t]] < 0) {
      const q = I[3 * t + 1];
      I[3 * t + 1] = I[3 * t + 2];
      I[3 * t + 2] = q;
    }
  const { vis, all } = seen(pos, I, views, R, true);
  let a = new Float32Array(weld.size),
    b = new Float32Array(weld.size);
  for (let i = 0; i < I.length; i++) {
    const t = Math.floor(i / 3);
    a[id[I[i]]] += vis[t];
    b[id[I[i]]] += all[t];
  }
  for (let round = 0; round < 2; round++) {
    const a2 = a.slice(),
      b2 = b.slice();
    for (let i = 0; i < I.length; i += 3) {
      const v = [id[I[i]], id[I[i + 1]], id[I[i + 2]]],
        sa = (a[v[0]] + a[v[1]] + a[v[2]]) * 0.25,
        sb = (b[v[0]] + b[v[1]] + b[v[2]]) * 0.25;
      for (const q of v) {
        a2[q] += sa;
        b2[q] += sb;
      }
    }
    a = a2;
    b = b2;
  }
  const open = (i) => {
      const q = id[i];
      return b[q] ? a[q] / b[q] : 0;
    },
    K = [];
  for (let i = 0; i < I.length; i += 3)
    if (Math.max(open(I[i]), open(I[i + 1]), open(I[i + 2])) > keep) K.push(I[i], I[i + 1], I[i + 2]);
  // The shading follows the turned faces.
  const F = new Float32Array(n * 3);
  for (let i = 0; i < K.length; i += 3) {
    const [p, q, t] = [K[i] * 3, K[i + 1] * 3, K[i + 2] * 3],
      u = [0, 1, 2].map((k) => pos[q + k] - pos[p + k]),
      v = [0, 1, 2].map((k) => pos[t + k] - pos[p + k]),
      c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const o of [p, q, t]) for (let k = 0; k < 3; k++) F[o + k] += c[k];
  }
  for (let i = 0; i < n; i++) {
    const d = F[3 * i] * N[3 * i] + F[3 * i + 1] * N[3 * i + 1] + F[3 * i + 2] * N[3 * i + 2],
      l = Math.hypot(F[3 * i], F[3 * i + 1], F[3 * i + 2]);
    if (d < 0) for (let k = 0; k < 3; k++) N[3 * i + k] *= -1;
    else if (!d && l) for (let k = 0; k < 3; k++) N[3 * i + k] = F[3 * i + k] / l;
  }
  for (let i = 0; i < n; i++) {
    const o =
      Math.min(1, 0.28 + open(i) * 1.02) ** 0.55; /* colours are stored for the eye, the shader turns them into light */
    for (let k = 0; k < 3; k++) C[4 * i + k] = Math.round(C[4 * i + k] * o);
  }
  return {
    P: pos,
    N: Float32Array.from(N),
    C: Uint8Array.from(C),
    S: Uint8Array.from(S),
    I: Uint32Array.from(K),
    before: ni / 3,
  };
}
export function compact(m, I) {
  const map = new Map(),
    src = [],
    idx = new Uint32Array(I.length);
  I.forEach((v, i) => {
    let k = map.get(v);
    if (k === undefined) {
      k = src.length;
      map.set(v, k);
      src.push(v);
    }
    idx[i] = k;
  });
  const take = (a, w) => {
    const o = new a.constructor(src.length * w);
    src.forEach((v, i) => {
      for (let c = 0; c < w; c++) o[w * i + c] = a[w * v + c];
    });
    return o;
  };
  return { P: take(m.P, 3), N: take(m.N, 3), C: take(m.C, 4), S: take(m.S, 4), I: idx };
}
/** Joins equal corners and finds which triangles hang together, with the size of every such piece. */
function prepare(m) {
  if (m.piece) return m;
  const n = m.P.length / 3,
    map = new Map(),
    to = new Uint32Array(n),
    src = [],
    sum = [],
    next = []; // corners at one point share a normal unless the edge is sharper than about 45 degrees
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(m.P[3 * i] * 1e4)},${Math.round(m.P[3 * i + 1] * 1e4)},${Math.round(m.P[3 * i + 2] * 1e4)},${m.C[4 * i + 3]},${m.S[4 * i]},${m.S[4 * i + 2]},${m.S[4 * i + 3]}`,
      x = m.N[3 * i],
      y = m.N[3 * i + 1],
      z = m.N[3 * i + 2];
    let q = map.get(k),
      last = -1;
    while (q !== undefined && q >= 0) {
      const v = sum[q],
        l = Math.hypot(...v) || 1;
      if ((v[0] * x + v[1] * y + v[2] * z) / l > 0.7) break;
      last = q;
      q = next[q];
    }
    if (q === undefined || q < 0) {
      q = src.length;
      src.push(i);
      sum.push([x, y, z]);
      next.push(-1);
      if (last >= 0) next[last] = q;
      else map.set(k, q);
    } else {
      sum[q][0] += x;
      sum[q][1] += y;
      sum[q][2] += z;
    }
    to[i] = q;
  }
  const o = {
    P: new Float32Array(src.length * 3),
    N: new Float32Array(src.length * 3),
    C: new Uint8Array(src.length * 4),
    S: new Uint8Array(src.length * 4),
    I: Uint32Array.from(m.I, (v) => to[v]),
  };
  src.forEach((v, i) => {
    const l = Math.hypot(...sum[i]) || 1;
    for (let a = 0; a < 3; a++) {
      o.P[3 * i + a] = m.P[3 * v + a];
      o.N[3 * i + a] = sum[i][a] / l;
    }
    for (let a = 0; a < 4; a++) {
      o.C[4 * i + a] = m.C[4 * v + a];
      o.S[4 * i + a] = m.S[4 * v + a];
    }
  });
  const at = new Map(),
    id = new Uint32Array(src.length),
    up = [];
  for (let i = 0; i < src.length; i++) {
    const k = `${Math.round(o.P[3 * i] * 5e3)},${Math.round(o.P[3 * i + 1] * 5e3)},${Math.round(o.P[3 * i + 2] * 5e3)}`;
    let q = at.get(k);
    if (q === undefined) {
      q = up.length;
      at.set(k, q);
      up.push(q);
    }
    id[i] = q;
  }
  const same = new Set(),
    once = [];
  for (let i = 0; i < o.I.length; i += 3) {
    const t = [id[o.I[i]], id[o.I[i + 1]], id[o.I[i + 2]]].sort((a, b) => a - b);
    if (t[0] === t[1] || t[1] === t[2]) continue;
    const k = t.join();
    if (same.has(k)) continue;
    same.add(k);
    once.push(o.I[i], o.I[i + 1], o.I[i + 2]);
  }
  o.I = Uint32Array.from(once); // copies lying on each other block the reduction
  const root = (a) => {
    while (up[a] !== a) a = up[a] = up[up[a]];
    return a;
  };
  for (let i = 0; i < o.I.length; i += 3) {
    const a = root(id[o.I[i]]);
    up[root(id[o.I[i + 1]])] = a;
    up[root(id[o.I[i + 2]])] = a;
  }
  const box = new Map();
  o.piece = new Uint32Array(o.I.length / 3);
  for (let i = 0; i < o.I.length; i += 3) {
    const q = root(id[o.I[i]]);
    o.piece[i / 3] = q;
    let b = box.get(q);
    if (!b) box.set(q, (b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]));
    for (let c = 0; c < 3; c++)
      for (let a = 0; a < 3; a++) {
        const v = o.P[3 * o.I[i + c] + a];
        if (v < b[a]) b[a] = v;
        if (v > b[3 + a]) b[3 + a] = v;
      }
  }
  o.big = new Map([...box].map(([q, b]) => [q, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2])]));
  return o;
}
/** Reduces to about the wanted number of triangles. Details smaller than `small` metres go first; if that is not enough, the limit grows. */
export function reduce(src, tris, small = 0) {
  const m = prepare(src),
    cap = Math.max(...m.big.values()) * 0.14;
  src.piece ?? Object.assign(src, m);
  let out;
  for (let round = 0, limit = small; round < 14; round++, limit = Math.max(limit * 1.45, 0.012)) {
    if (limit > cap && out) break;
    const flags = round > 2 ? ['Permissive'] : [];
    const I = [];
    for (let t = 0; t < m.piece.length; t++)
      if (m.big.get(m.piece[t]) >= limit) I.push(m.I[3 * t], m.I[3 * t + 1], m.I[3 * t + 2]);
    if (!I.length) break;
    const cut = compact(m, Uint32Array.from(I)),
      n = cut.P.length / 3;
    if (I.length / 3 <= tris) return cut;
    const A = new Float32Array(n * 8);
    for (let i = 0; i < n; i++)
      A.set(
        [
          cut.N[3 * i],
          cut.N[3 * i + 1],
          cut.N[3 * i + 2],
          cut.C[4 * i] / 255,
          cut.C[4 * i + 1] / 255,
          cut.C[4 * i + 2] / 255,
          cut.C[4 * i + 3] / 255,
          cut.S[4 * i + 2] / 255,
        ],
        8 * i,
      );
    const [J] = MeshoptSimplifier.simplifyWithAttributes(
      cut.I,
      cut.P,
      3,
      A,
      8,
      [0.3, 0.3, 0.3, 0.2, 0.2, 0.2, 0.5, 0.5],
      null,
      tris * 3,
      1,
      flags,
    );
    out = compact(cut, J);
    if (J.length / 3 <= tris * 1.15) return out;
  }
  if (!out) throw new Error('nothing left after simplification');
  if (out.I.length / 3 > tris * 1.15) {
    const [J] = MeshoptSimplifier.simplifySloppy(out.I, out.P, 3, null, tris * 3, 1);
    if (J.length) return compact(out, J);
  } // broken surfaces that cannot be folded edge by edge
  return out;
}
/** A plain box as one piece of a car. */
function box(type, x0, y0, z0, x1, y1, z1, colour = SURFACE[type][0]) {
  const P = [],
    N = [],
    I = [],
    c = [
      [x0, x1],
      [y0, y1],
      [z0, z1],
    ];
  for (let a = 0; a < 3; a++)
    for (const s of [0, 1]) {
      const u = (a + 1) % 3,
        v = (a + 2) % 3,
        b = P.length / 3;
      for (const [p, q] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const w = [0, 0, 0];
        w[a] = c[a][s];
        w[u] = c[u][p];
        w[v] = c[v][q];
        P.push(...w);
        const n = [0, 0, 0];
        n[a] = s ? 1 : -1;
        N.push(...n);
      }
      if (s) I.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else I.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  return {
    part: {
      P: Float32Array.from(P),
      N: Float32Array.from(N),
      C: Uint8Array.from({ length: P.length }, (_, i) => colour[i % 3]),
      type,
    },
    I,
    lo: [x0, y0, z0],
    hi: [x1, y1, z1],
  };
}
/** The part of a polygon on one side of a plane across `axis`: above `limit` with `side` 1, below with -1. */
const clip = (polygon, axis, limit, side) =>
  polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length],
      a = (p[axis] - limit) * side,
      b = (q[axis] - limit) * side,
      out = a >= 0 ? [p] : [];
    if (a >= 0 !== b >= 0) out.push(p.map((v, k) => v + (a / (a - b)) * (q[k] - v)));
    return out;
  });

/** Where the nose and the tail are in every 2 cm band of height near the middle: number plates are hung there. */
export function faces({ P, I }) {
  const face = [[], []];
  for (let b = 0; b < 100; b++) {
    face[0].push(-1e9);
    face[1].push(-1e9);
  }
  // By the pieces of triangles inside each band: a flat bed or a bus's tail is a few large ones with no corner near
  // the middle, and a slanted one must not reach out at every height as far as its farthest corner.
  for (let i = 0; i < I.length; i += 3) {
    const triangle = [0, 1, 2].map((c) => [0, 1, 2].map((k) => P[3 * I[i + c] + k])),
      middle = clip(clip(triangle, 0, -0.24, 1), 0, 0.24, -1);
    if (!middle.length) continue;
    const y = middle.map((p) => p[1]);
    for (let b = Math.max(0, Math.floor(Math.min(...y) / 0.02)); b <= Math.max(...y) / 0.02 && b < 100; b++)
      for (const p of clip(clip(middle, 1, b * 0.02, 1), 1, (b + 1) * 0.02, -1)) {
        face[0][b] = Math.max(face[0][b], p[2]);
        face[1][b] = Math.max(face[1][b], -p[2]);
      }
  }
  return face;
}

/** Labo is the front of a Damas with a flat bed: everything behind the front doors is cut off, the cab is closed and the bed is built. */
function pickup(body, W, cut) {
  const out = [],
    rim = new Map();
  for (const c of body) {
    if (c.hi[2] <= cut) continue;
    if (c.lo[2] >= cut) {
      out.push(c);
      continue;
    }
    const s = c.part,
      P = [],
      N = [],
      C = [],
      I = [],
      put = (a, b, t) => {
        for (let k = 0; k < 3; k++) {
          P.push(s.P[3 * a + k] + t * (s.P[3 * b + k] - s.P[3 * a + k]));
          N.push(s.N[3 * a + k] + t * (s.N[3 * b + k] - s.N[3 * a + k]));
          C.push(s.C[3 * a + k]);
        }
        return P.length / 3 - 1;
      };
    for (let i = 0; i < c.I.length; i += 3) {
      const t = [c.I[i], c.I[i + 1], c.I[i + 2]],
        z = t.map((v) => s.P[3 * v + 2] - cut),
        poly = [];
      for (let k = 0; k < 3; k++) {
        const n = (k + 1) % 3;
        if (z[k] >= 0) poly.push(put(t[k], t[k], 0));
        if (z[k] >= 0 !== z[n] >= 0) {
          const v = put(t[k], t[n], z[k] / (z[k] - z[n])),
            y = Math.round(P[3 * v + 1] / 0.03);
          poly.push(v);
          if (s.type === 'paint' || s.type === 'glass') rim.set(y, Math.max(rim.get(y) ?? 0, Math.abs(P[3 * v])));
        }
      }
      for (let k = 2; k < poly.length; k++) I.push(poly[0], poly[k - 1], poly[k]);
    }
    if (I.length) {
      const lo = [1e9, 1e9, 1e9],
        hi = [-1e9, -1e9, -1e9];
      P.forEach((v, i) => {
        lo[i % 3] = Math.min(lo[i % 3], v);
        hi[i % 3] = Math.max(hi[i % 3], v);
      });
      out.push({
        part: { P: Float32Array.from(P), N: Float32Array.from(N), C: Uint8Array.from(C), type: s.type },
        I,
        lo,
        hi,
      });
    }
  }
  const rows = [...rim].sort((a, b) => a[0] - b[0]);
  if (rows.length < 12) throw new Error('cab cut not found');
  for (let i = 0; i + 1 < rows.length; i++)
    out.push(
      box(
        'paint',
        -Math.min(rows[i][1], rows[i + 1][1]),
        rows[i][0] * 0.03,
        cut - 0.012,
        Math.min(rows[i][1], rows[i + 1][1]),
        rows[i + 1][0] * 0.03,
        cut + 0.004,
      ),
    );
  const a = cut - 0.06,
    e = a - 2.12,
    b = (...q) => out.push(box(...q));
  b('black', -0.52, 1.2, cut - 0.02, 0.52, 1.66, cut - 0.01);
  b('glass', -0.48, 1.24, cut - 0.026, 0.48, 1.62, cut - 0.015);
  b('paint', -0.69, 0.66, e, 0.69, 0.71, a);
  for (const s of [-1, 1]) {
    const x = (p, q) => (s > 0 ? [p, q] : [-q, -p]),
      [x0, x1] = x(0.66, 0.69),
      [h0, h1] = x(0.69, 0.706),
      [c0, c1] = x(0.3, 0.38),
      [l0, l1] = x(0.5, 0.66),
      [t0, t1] = x(0.41, 0.5),
      [g0, g1] = x(0.5, 0.69);
    b('paint', x0, 0.71, e, x1, 1, a);
    for (let k = 0; k < 5; k++) {
      const z = a - 0.16 - k * 0.45;
      b('paint', h0, 0.72, z - 0.02, h1, 0.99, z + 0.02);
      b('black', h0, 0.665, z - 0.05, h1, 0.72, z + 0.05);
    }
    b('black', c0, 0.42, e + 0.08, c1, 0.66, cut);
    b('tail', l0, 0.5, e - 0.02, l1, 0.6, e + 0.02);
    b('turn', t0, 0.5, e - 0.02, t1, 0.6, e + 0.02);
    b('black', g0, 0.3, W[2].z - 0.1 - W[2].r - 0.1, g1, 0.64, W[2].z - 0.1 - W[2].r - 0.085);
  }
  b('paint', -0.66, 0.71, e, 0.66, 1, e + 0.03);
  b('paint', -0.66, 0.71, a - 0.03, 0.66, 1.06, a);
  b('black', -0.66, 1.06, a - 0.035, 0.66, 1.1, a + 0.005);
  for (const x of [-0.64, -0.02, 0.6]) b('black', x, 1.1, a - 0.03, x + 0.04, 1.42, a);
  b('black', -0.64, 1.4, a - 0.03, 0.64, 1.44, a);
  b('black', -0.32, 0.47, e - 0.012, 0.32, 0.63, e + 0.02);
  const shift = -(e + Math.max(...out.map((c) => c.hi[2]))) / 2,
    moved = new Set();
  for (const c of out)
    if (!moved.has(c.part)) {
      moved.add(c.part);
      for (let i = 2; i < c.part.P.length; i += 3) c.part.P[i] += shift;
    }
  return { body: out, shift, back: -0.1 };
}
/**
 * A rear lamp's lens, one piece of glass in the source, is cut by height into what lights by itself: the marker and stop
 * lamp above, a white strip, the indicator below. Each zone is brightest in its middle, like a reflector behind glass.
 */
export function tailLens(all) {
  const lens = all.filter((c) => c.part.type === 'taillens');
  if (!lens.length) return all;
  // Each side has its own lamp: the box of its lens, to place a point in it.
  const boxes = [0, 1].map(() => ({ lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }));
  const side = (P, v) => boxes[+(P[3 * v] > 0)];
  for (const c of lens)
    for (const v of c.I)
      for (let k = 0; k < 3; k++) {
        const b = side(c.part.P, v);
        b.lo[k] = Math.min(b.lo[k], c.part.P[3 * v + k]);
        b.hi[k] = Math.max(b.hi[k], c.part.P[3 * v + k]);
      }
  /** Zone, its heights as parts of the lamp's, its colour. */
  const zones = [
    ['turn', 0, 0.3, [170, 44, 10]],
    ['lens', 0.3, 0.42, SURFACE.lens[0]],
    ['tail', 0.42, 1, SURFACE.tail[0]],
  ];
  const out = all.filter((c) => c.part.type !== 'taillens');
  for (const c of lens) {
    const { P, N } = c.part,
      up = (v) => (P[3 * v + 1] - side(P, v).lo[1]) / (side(P, v).hi[1] - side(P, v).lo[1] || 1);
    for (const [type, from, to, colour] of zones) {
      const I = [];
      for (let i = 0; i < c.I.length; i += 3) {
        const t = [c.I[i], c.I[i + 1], c.I[i + 2]],
          y = (up(t[0]) + up(t[1]) + up(t[2])) / 3;
        if (y >= from && (y < to || to === 1)) I.push(...t);
      }
      if (!I.length) continue;
      const C = new Uint8Array(c.part.C.length),
        lo = [1e9, 1e9, 1e9],
        hi = [-1e9, -1e9, -1e9];
      for (const v of I) {
        const b = side(P, v),
          across = (P[3 * v] - b.lo[0]) / (b.hi[0] - b.lo[0] || 1),
          edge = Math.min(1, 2 * Math.max(Math.abs(across - 0.5), Math.abs((up(v) - from) / (to - from) - 0.5))),
          shine = 1.2 - 0.55 * edge ** 2;
        for (let k = 0; k < 3; k++) {
          C[3 * v + k] = Math.min(255, colour[k] * shine);
          lo[k] = Math.min(lo[k], P[3 * v + k]);
          hi[k] = Math.max(hi[k], P[3 * v + k]);
        }
      }
      out.push({ part: { P, N, C, type }, I, lo, hi });
    }
  }
  return out;
}
export async function model(file, spec) {
  const { list, dropped, size } = await parts(file, spec),
    all = tailLens(list.flatMap(pieces)),
    W = findWheels(all, spec.sourceLength ?? spec.size[0]),
    sets = [[], [], [], []],
    body = [];
  for (const c of all)
    if (c.part.type === 'glass' && c.hi[1] < spec.lampBelow)
      c.part = {
        ...c.part,
        P: c.part.P.slice(),
        type: 'headlight',
        C: Uint8Array.from(c.part.C, (_, i) => SURFACE.headlight[0][i % 3]),
      }; // one glass for windows and lamps: the low ones are lamps
  for (const c of all) {
    const at = W.findIndex(
      (w) =>
        c.lo[1] > w.y - w.r * 1.05 &&
        c.hi[1] < w.y + w.r * 1.05 &&
        c.lo[2] > w.z - w.r * 1.05 &&
        c.hi[2] < w.z + w.r * 1.05 &&
        c.lo[0] > w.x0 - 0.12 &&
        c.hi[0] < w.x1 + 0.12,
    );
    (at < 0 ? body : sets[at]).push(c);
  }
  if (spec.roofCut) {
    const [y, z0, z1] = spec.roofCut,
      over = (v) => v[1] > y && v[2] > z0 && v[2] < z1;
    let top = 0;
    for (const c of body) {
      const P = c.part.P,
        I = [];
      for (let i = 0; i < c.I.length; i += 3) {
        const t = [0, 1, 2].map((k) => P.subarray(3 * c.I[i + k], 3 * c.I[i + k] + 3));
        if (t.some(over)) continue;
        I.push(c.I[i], c.I[i + 1], c.I[i + 2]);
        for (const v of t) top = Math.max(top, v[1]);
      }
      if (I.length < c.I.length)
        c.I = pieces({ P, I })
          .filter((q) => q.lo[1] < y - 0.13 || Math.hypot(...q.hi.map((v, k) => v - q.lo[k])) > 1.2)
          .flatMap((q) => q.I); /* and no crumbs of it */
    }
    size[2] = top;
  } // a fairing the local version does not have
  for (const [type, ...q] of spec.covers ?? [])
    body.push(box(type, ...q, (type === 'paint' && spec.factoryColour) || undefined)); // covers what the author left open
  if (spec.tyreRatio)
    sets.forEach((set, i) => {
      const w = W[i];
      for (const c of [...set]) {
        if (c.part.type !== 'rim') continue;
        const P = c.part.P,
          tyre = [],
          rim = [];
        for (let k = 0; k < c.I.length; k += 3) {
          const t = [c.I[k], c.I[k + 1], c.I[k + 2]],
            y = t.reduce((a, v) => a + P[3 * v + 1], 0) / 3 - w.y,
            z = t.reduce((a, v) => a + P[3 * v + 2], 0) / 3 - w.z;
          (Math.hypot(y, z) > w.r * spec.tyreRatio ? tyre : rim).push(...t);
        }
        c.I = rim;
        if (tyre.length)
          set.push({
            ...c,
            I: tyre,
            part: { ...c.part, type: 'tyre', C: Uint8Array.from(c.part.C, (_, q) => SURFACE.tyre[0][q % 3]) },
          });
      }
    }); // tyre and rim drawn on one picture
  let shift = 0,
    back = 0,
    sign;
  if (spec.cabCut !== undefined) {
    const q = pickup(body, W, spec.cabCut);
    body.length = 0;
    body.push(...q.body);
    ({ shift, back } = q);
    size[0] = spec.size[0];
  }
  if (spec.signZ) {
    let top = 0;
    for (const c of body)
      for (const v of c.I)
        if (Math.abs(c.part.P[3 * v]) < 0.25 && Math.abs(c.part.P[3 * v + 2] - spec.signZ) < 0.12)
          top = Math.max(top, c.part.P[3 * v + 1]);
    body.push(
      box('black', -0.27, top - 0.02, spec.signZ - 0.09, 0.27, top + 0.025, spec.signZ + 0.09),
      box('taxi', -0.25, top + 0.025, spec.signZ - 0.065, 0.25, top + 0.155, spec.signZ + 0.065),
    );
    sign = { y: top + 0.09, z: [spec.signZ + 0.067, spec.signZ - 0.067] };
  }
  const mesh = bake(body, 44, 1000, 0.012),
    wheels = {};
  // The player's own car alone opens its driver's door: then the cabin of the original is kept to be seen through it.
  let open;
  if (spec.door) {
    const cabin = new RegExp(spec.door.cabin),
      own = body.filter((c) => c.part.node?.startsWith(spec.door.node)),
      inside = body.filter((c) => !own.includes(c) && cabin.test(c.part.node ?? '')),
      rest = body.filter((c) => !own.includes(c) && !inside.includes(c));
    if (!own.length || !inside.length) throw new Error(`no door or cabin: ${own.length} and ${inside.length} pieces`);
    const door = hingeOf(own);
    open = {
      body: bake(rest, 44, 1000, 0.012),
      cabin: join([...inside, ...lining(door, size[2])]),
      door: join(own),
      ...door,
    };
  }
  // One wheel is enough: the best one is shared by all four corners, mirrored on the other side.
  sets.forEach((s, i) => {
    const w = W[i],
      cx = (w.x0 + w.x1) / 2,
      m = bake(s, 26, 520, 0.004);
    for (let v = 0; v < m.P.length / 3; v++) {
      m.P[3 * v] -= cx;
      m.P[3 * v + 1] -= w.y;
      m.P[3 * v + 2] -= w.z;
    }
    wheels[w.name] = { mesh: m, p: [cx, w.y, w.z + shift + (i > 1 ? back : 0)], r: w.r };
  });
  const kinds = {};
  for (const p of list) kinds[`${p.name}=${p.type}`] = (kinds[`${p.name}=${p.type}`] ?? 0) + p.I.length / 3;
  return { mesh, wheels, open, size, dropped, kinds, sign };
}
/** All levels of one car, computed in its own thread so that several cars use several cores. */
export async function levels(file, name, spec, want) {
  const { share, name: label, paintable, plateHeight, source, ...shape } = spec,
    code = createHash('sha256')
      .update(fs.readFileSync(new URL(import.meta.url)))
      .digest('hex'),
    only = process.env.ONLY?.split(','),
    key = JSON.stringify([fs.statSync(file).mtimeMs, shape, want]),
    cache = path.join(path.dirname(file), `${name}.cache`);
  if (fs.existsSync(cache)) {
    const c = v8.deserialize(fs.readFileSync(cache));
    if (c.key === key && (c.code === code || (only && !only.includes(name)))) return c.value;
  }
  const value = await work(file, spec, want);
  fs.writeFileSync(cache, v8.serialize({ key, code, value }));
  return value;
}
const work = (file, spec, want) =>
  new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { file, spec, want } });
    w.on('message', ok);
    w.on('error', no);
  });
if (!isMainThread && workerData?.want) {
  const { file, spec, want } = workerData,
    t = performance.now(),
    { mesh, wheels: W, open, size, kinds, sign } = await model(file, spec),
    wheels = (n, small) => Object.fromEntries(Object.entries(W).map(([c, w]) => [c, reduce(w.mesh, n, small)]));
  const whole = merge([[mesh], ...Object.values(W).map((w) => [w.mesh, w.p])]);
  const skin = shell(whole, 0.034 * Math.max(1, spec.size[0] / 6));
  const face = faces(mesh);
  parentPort.postMessage({
    sign,
    before: mesh.before,
    size,
    kinds,
    face,
    at: Object.fromEntries(Object.entries(W).map(([c, w]) => [c, { p: w.p, r: w.r }])),
    near: { body: reduce(mesh, want.near, 0.03), wheels: wheels(want.wheel, 0.015) },
    mid: skin(want.mid),
    far: skin(want.far),
    heroes: want.heroes.map((n) => {
      const small = n > 30000 ? 0 : 0.012,
        part = (m, share) => reduce(m, Math.round(n * share), small);
      return {
        body: open
          ? merge([[part(open.body, 0.56)], [part(open.cabin, 0.1)], [marked(part(open.door, 0.08))]])
          : part(mesh, 0.72),
        wheels: wheels(Math.round(n * 0.07), 0),
      };
    }),
    door: open && { hinge: open.hinge, handle: open.handle },
    seconds: (performance.now() - t) / 1000,
  });
}
if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === path.join(HERE, 'model.mjs')) {
  // node model.mjs cobalt : report only
  const k = process.argv[2],
    spec = JSON.parse(fs.readFileSync(path.join(HERE, 'cars.json'), 'utf8'))[k],
    t = performance.now(),
    r = await model(sourceFile(spec.from ?? k), spec);
  console.log(
    k,
    'size',
    r.size.map((v) => v.toFixed(2)).join(' x '),
    'dropped',
    r.dropped,
    '| body',
    r.mesh.before,
    '->',
    r.mesh.I.length / 3,
    '| wheels',
    Object.values(r.wheels)
      .map((w) => `${w.mesh.I.length / 3} r${w.r.toFixed(3)} z${w.p[2].toFixed(2)} x${w.p[0].toFixed(2)}`)
      .join('; '),
    `${((performance.now() - t) / 1000).toFixed(1)} s`,
  );
  console.log(
    Object.entries(r.kinds)
      .sort((a, b) => b[1] - a[1])
      .map((e) => e.join(' '))
      .join('\n'),
  );
}
