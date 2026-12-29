// Shared parts of the plant makers: a seeded random, the painted texture atlas and a mesh builder.
// Atlas, 1024 px: a leaf cluster in the upper left 768 x 768, bark in the right quarter.
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { Color, Vector3 } from 'three';

export function random(seed) {
  let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  return (from = 0, to = 1) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return from + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (to - from);
  };
}

const shade = (hex, k) => `#${new Color(hex).multiplyScalar(k).getHexString()}`;

/** Outline of one leaf, 2 units long, pointing up. */
const SHAPES = {
  // Plane tree: five lobes.
  palm: 'M0,-1 L.22,-.45 L.85,-.6 L.6,-.05 L1,.25 L.38,.35 L.3,.8 L0,.55 L-.3,.8 L-.38,.35 L-1,.25 L-.6,-.05 L-.85,-.6 L-.22,-.45 Z',
  oval: 'M0,-1 C.65,-.55 .65,.45 0,1 C-.65,.45 -.65,-.55 0,-1 Z',
  narrow: 'M0,-1 C.3,-.5 .3,.5 0,1 C-.3,.5 -.3,-.5 0,-1 Z',
  needle: 'M0,-1 L.16,0 L0,1 L-.16,0 Z',
  petal: 'M0,-1 C.9,-.9 .9,.9 0,1 C-.9,.9 -.9,-.9 0,-1 Z',
};

/** A round cluster of leaves on a transparent ground. */
export async function cluster({ shape, colours, leaves, size, flowers = [] }, rnd, side = 768) {
  const half = side / 2;
  const one = (colour, scale) => {
    const angle = rnd(0, Math.PI * 2);
    const r = Math.sqrt(rnd()) * (half - scale * 1.1);
    return `<path d="${SHAPES[shape]}" fill="${colour}" transform="translate(${(half + Math.cos(angle) * r).toFixed(1)} ${(half + Math.sin(angle) * r).toFixed(1)}) rotate(${rnd(0, 360).toFixed(0)}) scale(${scale.toFixed(1)})"/>`;
  };
  const marks = [];
  // Dark leaves first, light ones on top: the cluster gets depth without any lighting.
  for (let i = 0; i < leaves; i++) {
    const depth = i / leaves;
    marks.push(one(shade(colours[Math.floor(rnd(0, colours.length))], 0.62 + depth * 0.5), size * rnd(0.75, 1.15)));
  }
  for (const [colour, count, scale] of flowers)
    for (let i = 0; i < count; i++) marks.push(one(colour, scale * rnd(0.8, 1.2)));
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${marks.join('')}</svg>`),
  )
    .png()
    .toBuffer();
}

/** `solid` fills the leaf square edge to edge, for crowns that are not cut out. */
export async function atlas(leaf, bark, rnd, solid = false) {
  const lines = Array.from({ length: 150 }, () => {
    const x = rnd(768, 1024).toFixed(0);
    return `<rect x="${x}" y="${rnd(0, 1000).toFixed(0)}" width="${rnd(3, 11).toFixed(0)}" height="${rnd(30, 140).toFixed(0)}" fill="${shade(bark, rnd(0.6, 1.25))}" opacity="0.7"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect x="768" width="256" height="1024" fill="${bark}"/>${lines.join('')}</svg>`;
  const layers = [{ input: await cluster(leaf, rnd), left: 0, top: 0 }];
  if (solid) {
    const ground = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="768"><rect width="768" height="768" fill="${shade(leaf.colours[0], 0.6)}"/></svg>`;
    const small = await cluster(leaf, rnd, 512);
    layers.unshift({ input: Buffer.from(ground), left: 0, top: 0 });
    for (const [left, top] of [
      [0, 0],
      [256, 0],
      [0, 256],
      [256, 256],
    ])
      layers.splice(1, 0, { input: small, left, top });
  }
  return sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
}

/** Collects triangles that share one texture. */
export function builder() {
  const P = [];
  const N = [];
  const UV = [];
  const I = [];
  const vertex = (p, n, u, v) => {
    P.push(p.x, p.y, p.z);
    N.push(n.x, n.y, n.z);
    UV.push(u, v);
    return P.length / 3 - 1;
  };
  return {
    /** A tapered branch from `a` to `b`, textured with bark. */
    tube(a, b, r0, r1, sides) {
      const axis = b.clone().sub(a).normalize();
      const x = new Vector3(1, 0, 0);
      if (Math.abs(axis.x) > 0.9) x.set(0, 0, 1);
      const u = x.clone().cross(axis).normalize();
      const w = axis.clone().cross(u);
      const rings = [
        [a, r0],
        [b, r1],
      ].map(([at, r], end) =>
        Array.from({ length: sides + 1 }, (_, i) => {
          const angle = (i / sides) * Math.PI * 2;
          const n = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(w, Math.sin(angle));
          return vertex(at.clone().addScaledVector(n, r), n, 0.76 + (0.23 * i) / sides, end ? 0.02 : 0.98);
        }),
      );
      for (let i = 0; i < sides; i++) {
        I.push(rings[0][i], rings[0][i + 1], rings[1][i]);
        // A branch that ends in a point has one triangle a side.
        if (r1) I.push(rings[0][i + 1], rings[1][i + 1], rings[1][i]);
      }
    },
    /**
     * A flat card centred on `at`, spanned by `right` and `up` (half sizes), lit as if its normal were `normal`.
     * `uv` is the used part of the texture: [u0, v0, u1, v1].
     */
    card(at, right, up, normal, uv = [0, 0, 0.75, 0.75]) {
      const corner = (sx, sy) => at.clone().addScaledVector(right, sx).addScaledVector(up, sy);
      const [u0, v0, u1, v1] = uv;
      const a = vertex(corner(-1, -1), normal, u0, v1);
      const b = vertex(corner(1, -1), normal, u1, v1);
      const c = vertex(corner(1, 1), normal, u1, v0);
      const d = vertex(corner(-1, 1), normal, u0, v0);
      I.push(a, b, c, a, c, d);
    },
    /**
     * Triangles of a closed shape around `centre`, three points each. Every one is turned to face outwards, so one side
     * is enough. `uv` gives the square of the leaf picture one triangle shows: [left, top, size].
     */
    shell(points, centre, normalAt, uv) {
      for (let i = 0; i < points.length; i += 3) {
        let [a, b, c] = points.slice(i, i + 3);
        const out = a.clone().add(b).add(c).divideScalar(3).sub(centre);
        if (b.clone().sub(a).cross(c.clone().sub(a)).dot(out) < 0) [b, c] = [c, b];
        const [u, v, s] = uv();
        I.push(
          vertex(a, normalAt(a), u, v + s),
          vertex(b, normalAt(b), u + s, v + s),
          vertex(c, normalAt(c), u + s / 2, v),
        );
      }
    },
    /**
     * A glTF document with this mesh: cut out by the picture's transparency and visible from both sides, or `solid`,
     * which a phone draws far faster.
     */
    document(image, solid = false) {
      const doc = new Document();
      const buffer = doc.createBuffer();
      const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
      const texture = doc.createTexture('plant').setImage(image).setMimeType('image/png');
      const material = doc
        .createMaterial('plant')
        .setBaseColorTexture(texture)
        .setAlphaMode(solid ? 'OPAQUE' : 'MASK')
        .setAlphaCutoff(0.4)
        .setDoubleSided(!solid)
        .setMetallicFactor(0)
        .setRoughnessFactor(0.9);
      const primitive = doc
        .createPrimitive()
        .setMaterial(material)
        .setAttribute('POSITION', accessor('VEC3', new Float32Array(P)))
        .setAttribute('NORMAL', accessor('VEC3', new Float32Array(N)))
        .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(UV)))
        .setIndices(accessor('SCALAR', new Uint32Array(I)));
      doc.createScene().addChild(doc.createNode('plant').setMesh(doc.createMesh('plant').addPrimitive(primitive)));
      return doc;
    },
  };
}
