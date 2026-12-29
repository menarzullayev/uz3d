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
export async function cluster({ shape, colours, leaves, size, flowers = [], open = false }, rnd, side = 768) {
  const half = side / 2;
  // An open sprig: its leaves hang in a few bunches, so the card's outline is ragged and the sky shows through.
  const bunches = open
    ? Array.from({ length: 6 }, (_, i) => {
        const angle = i * 2.39996 + rnd(-0.4, 0.4);
        const r = i ? rnd(0.45, 0.66) * half : 0;
        return [half + Math.cos(angle) * r, half + Math.sin(angle) * r];
      })
    : [[half, half]];
  let next = 0;
  const one = (colour, scale) => {
    const [cx, cy] = bunches[next++ % bunches.length];
    const angle = rnd(0, Math.PI * 2);
    const r =
      Math.sqrt(rnd()) *
      (open ? Math.min(half * 0.34, half - Math.hypot(cx - half, cy - half) - scale) : half - scale * 1.1);
    return `<path d="${SHAPES[shape]}" fill="${colour}" transform="translate(${(cx + Math.cos(angle) * r).toFixed(1)} ${(cy + Math.sin(angle) * r).toFixed(1)}) rotate(${rnd(0, 360).toFixed(0)}) scale(${scale.toFixed(1)})"/>`;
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

/**
 * Bark in the right quarter of the picture, as [x, y, width, height] marks in its colour and, for the relief, in grey:
 * a plane tree sheds flakes, a poplar has short dark dashes, the others furrows.
 */
function barkMarks(style, bark, rnd) {
  const paint = [];
  const height = [];
  const both = (shape, colour, level) => {
    paint.push(`<${shape} fill="${colour}"/>`);
    height.push(`<${shape} fill="rgb(${level},${level},${level})"/>`);
  };
  if (!style) {
    // As every plant built before has it, drawn from the plant's own stream: a rebuild gives the same picture.
    for (let i = 0; i < 150; i++) {
      const x = rnd(768, 1024).toFixed(0);
      paint.push(
        `<rect x="${x}" y="${rnd(0, 1000).toFixed(0)}" width="${rnd(3, 11).toFixed(0)}" height="${rnd(30, 140).toFixed(0)}" fill="${shade(bark, rnd(0.6, 1.25))}" opacity="0.7"/>`,
      );
    }
  } else if (style === 'flakes') {
    const colours = ['#d9d1b0', '#9a9c7c', '#8d7b62', '#c9bfa0', '#e3dcc2'];
    for (let i = 0; i < 260; i++) {
      const [x, y, r] = [rnd(768, 1024), rnd(-20, 1044), rnd(9, 30)];
      const points = Array.from({ length: 8 }, (_, k) => {
        const a = (k / 8) * Math.PI * 2;
        const out = r * rnd(0.55, 1.25);
        return `${(x + Math.cos(a) * out).toFixed(0)},${(y + Math.sin(a) * out * 1.7).toFixed(0)}`;
      });
      const c = Math.floor(rnd(0, colours.length));
      both(`polygon points="${points.join(' ')}"`, colours[c], 90 + c * 22);
    }
  } else if (style === 'dashes') {
    for (let i = 0; i < 260; i++)
      both(
        `rect x="${rnd(768, 1010).toFixed(0)}" y="${rnd(0, 1020).toFixed(0)}" width="${rnd(8, 34).toFixed(0)}" height="${rnd(2, 6).toFixed(0)}"`,
        shade(bark, rnd(0.35, 0.7)),
        60,
      );
  } else {
    for (let i = 0; i < 330; i++) {
      const dark = rnd() < 0.6;
      both(
        `rect x="${rnd(768, 1020).toFixed(0)}" y="${rnd(-60, 1000).toFixed(0)}" width="${rnd(3, 9).toFixed(0)}" height="${rnd(30, 150).toFixed(0)}" rx="3"`,
        shade(bark, dark ? rnd(0.4, 0.7) : rnd(1.1, 1.35)),
        dark ? 50 : 190,
      );
    }
  }
  return { paint, height };
}

/** A tangent space normal map from a grey height picture: the steeper the step, the more the light catches it. */
async function normals(height) {
  const { data, info } = await sharp(height).greyscale().blur(1.2).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const at = (x, y) => data[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * channels];
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // The leaves' three quarters stay flat.
      const k = x < w * 0.75 ? 0 : 1 / 60;
      const n = new Vector3((at(x - 1, y) - at(x + 1, y)) * k, (at(x, y + 1) - at(x, y - 1)) * k, 1).normalize();
      out.set(
        [n.x, n.y, n.z].map((v) => Math.round(v * 127.5 + 127.5)),
        (y * w + x) * 3,
      );
    }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

/**
 * The picture of a plant (`picture`) and, given a bark `style`, the normal map of its bark (`relief`). `solid` fills
 * the leaf square edge to edge, for crowns that are not cut out.
 */
export async function atlas(leaf, bark, rnd, solid = false, style) {
  const marks = barkMarks(style, bark, style ? random(`${style}${bark}`) : rnd);
  const sheet = (ground, shapes) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><clipPath id="c"><rect x="768" width="256" height="1024"/></clipPath><rect x="768" width="256" height="1024" fill="${ground}"/><g clip-path="url(#c)">${shapes.join('')}</g></svg>`,
    );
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
  return {
    picture: await sharp(sheet(bark, marks.paint)).composite(layers).png().toBuffer(),
    relief: style && !solid ? await normals(sheet('rgb(128,128,128)', marks.height)) : undefined,
  };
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
    tube(a, b, r0, r1, sides, [v0, v1] = [0.98, 0.02]) {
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
          return vertex(at.clone().addScaledVector(n, r), n, 0.76 + (0.23 * i) / sides, end ? v1 : v0);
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
    document(image, solid = false, relief) {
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
      if (relief) material.setNormalTexture(doc.createTexture('bark').setImage(relief).setMimeType('image/png'));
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
