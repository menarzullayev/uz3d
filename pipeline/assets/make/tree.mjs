// Street trees of Tashkent. Level 0: trunk, forking branches and many leaf cards; level 1: fewer and larger;
// level 2: three crossed cards with a picture of the whole tree, drawn from the same branches and leaves.
// A phone cannot shade cut-out cards for a whole street (18 fps on a Redmi A5), so its trees are solid: lumps of
// foliage, or stacked cones, on the same trunk.
import sharp from 'sharp';
import { IcosahedronGeometry, Quaternion, Vector3 } from 'three';
import { atlas, builder, cluster, random } from '../plants.mjs';

/** Metres. `crown` is [half width, half height] around the height `centre`; a cone narrows towards the top. */
export const SPECIES = {
  chinar: {
    height: 14,
    fork: 3.6,
    girth: 0.36,
    crown: [5.4, 4.9],
    centre: 9.1,
    bark: '#b3a78c',
    leaf: { shape: 'palm', colours: ['#5f8f33', '#76a23c', '#4d7d2b'], leaves: 150, size: 62 },
    style: 'flakes',
    near: { leaves: 46, size: 82 },
    card: 1.05,
  },
  elm: {
    height: 10,
    fork: 2.4,
    girth: 0.28,
    crown: [4.3, 3.7],
    centre: 6.3,
    bark: '#6f5d49',
    leaf: { shape: 'oval', colours: ['#456d29', '#56802f', '#3b6124'], leaves: 260, size: 40 },
    style: 'furrows',
    near: { leaves: 70, size: 66 },
    card: 0.85,
  },
  poplar: {
    height: 16,
    fork: 1.6,
    girth: 0.24,
    crown: [1.6, 7],
    centre: 9,
    bark: '#a7a493',
    leaf: { shape: 'oval', colours: ['#5d8f3b', '#6fa043', '#4c7b30'], leaves: 230, size: 44 },
    style: 'dashes',
    near: { leaves: 42, size: 80 },
    card: 0.7,
  },
  mulberry: {
    height: 6,
    fork: 2,
    girth: 0.26,
    crown: [3.1, 2.1],
    centre: 4,
    bark: '#7d6a52',
    leaf: { shape: 'oval', colours: ['#4f7f2c', '#66963a'], leaves: 170, size: 56 },
    style: 'furrows',
    near: { leaves: 40, size: 90 },
    card: 0.7,
  },
  chestnut: {
    height: 9,
    fork: 2.6,
    girth: 0.27,
    crown: [3.6, 3.2],
    centre: 5.8,
    bark: '#6b5a4a',
    leaf: {
      shape: 'oval',
      colours: ['#3f6b27', '#4f7c2e'],
      leaves: 130,
      size: 70,
      flowers: [['#f3ecd8', 14, 26]],
    },
    style: 'furrows',
    near: { leaves: 30, size: 100 },
    card: 0.85,
  },
  spruce: {
    height: 9,
    fork: 1.2,
    girth: 0.22,
    crown: [2.3, 3.9],
    centre: 5.1,
    cone: true,
    bark: '#5b4a3c',
    leaf: { shape: 'needle', colours: ['#2f5236', '#3c6141', '#284630'], leaves: 1300, size: 44 },
    card: 0.8,
  },
};

/** A broadleaf near and at middle distance: `size` of its cards is a part of the species' `card`. */
const DETAIL = [
  { sides: 9, limbs: 6, branches: 4, twigs: 1, twigSides: 3, cards: 1100, size: 0.68 },
  { sides: 5, limbs: 4, branches: 2, twigs: 0, twigSides: 3, cards: 240, size: 1.15 },
];
/** The same for a conifer, whose flat needle layers are few and wide. */
const CONE = [
  { sides: 8, branches: 9, twigs: 2, twigSides: 3, cards: 520, size: 1 },
  { sides: 4, branches: 5, twigs: 0, twigSides: 3, cards: 115, size: 1.85 },
];
const UP = new Vector3(0, 1, 0);

/** A conifer's wood: a straight trunk and branches all the way up. Each limb is [from, to, r0, r1, sides]. */
function conifer(tree, detail, rnd, widthAt, inCrown) {
  const [, tall] = tree.crown;
  const lean = new Vector3(rnd(-0.15, 0.15), tree.fork, rnd(-0.15, 0.15));
  const top = new Vector3(lean.x * 1.4, tree.centre + tall * 0.85, lean.z * 1.4);
  const limbs = [
    [new Vector3(0, -0.05, 0), lean, tree.girth, tree.girth * 0.7, detail.sides],
    [lean, top, tree.girth * 0.7, tree.girth * 0.12, detail.sides],
  ];
  const tips = [];
  for (let i = 0; i < detail.branches; i++) {
    const from = lean.clone().lerp(top, (i / detail.branches) * 0.8);
    const angle = i * 2.39996 + rnd(-0.3, 0.3);
    const y = Math.min(tree.centre + tall * 0.8, from.y + rnd(0.15, 0.5) * tall * 0.2);
    const r = Math.max(0.5, widthAt(y) * rnd(0.6, 0.85));
    const to = new Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
    limbs.push([from, to, tree.girth * 0.32, tree.girth * 0.07, detail.twigSides]);
    tips.push(to);
    for (let j = 0; j < detail.twigs; j++) {
      const start = from.clone().lerp(to, rnd(0.45, 0.75));
      const end = start.clone().lerp(inCrown(0.95), 0.55);
      limbs.push([start, end, tree.girth * 0.12, tree.girth * 0.03, detail.twigSides]);
      tips.push(end);
    }
  }
  return { limbs, tips };
}

/** A broadleaf's wood: a root collar, a bent trunk, three main limbs and a leader, their branches and twigs. */
function broadleaf(tree, detail, rnd, widthAt, inCrown) {
  const [, tall] = tree.crown;
  const g = tree.girth;
  const limbs = [];
  const tips = [];
  const add = (a, b, r0, r1, sides) => limbs.push([a, b, r0, r1, sides]);
  const collar = new Vector3(0, 0.35, 0);
  const bend = new Vector3(rnd(-0.22, 0.22), tree.fork * 0.55, rnd(-0.22, 0.22));
  const fork = new Vector3(rnd(-0.18, 0.18), tree.fork, rnd(-0.18, 0.18));
  add(new Vector3(0, -0.05, 0), collar, g * 1.7, g * 1.08, detail.sides);
  add(collar, bend, g * 1.08, g * 0.86, detail.sides);
  add(bend, fork, g * 0.86, g * 0.68, detail.sides);
  const top = new Vector3(fork.x * 1.5, tree.centre + tall * 0.6, fork.z * 1.5);
  add(fork, top, g * 0.55, g * 0.1, detail.limbs);
  tips.push(top);
  const turn = rnd(0, Math.PI * 2);
  for (let i = 0; i < 3; i++) {
    const angle = turn + (i * Math.PI * 2) / 3 + rnd(-0.35, 0.35);
    const out = (y, reach) => {
      const r = widthAt(y) * reach;
      return new Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
    };
    const high = top.y - fork.y;
    const mid = out(fork.y + high * rnd(0.35, 0.5), 0.38);
    const end = out(fork.y + high * rnd(0.65, 0.85), 0.72);
    add(fork, mid, g * 0.55, g * 0.36, detail.limbs);
    add(mid, end, g * 0.36, g * 0.1, detail.limbs);
    tips.push(end);
    for (let j = 0; j < detail.branches; j++) {
      const from = j ? mid.clone().lerp(end, (j - 1) / detail.branches) : fork.clone().lerp(mid, 0.7);
      const to = from.clone().lerp(inCrown(0.95, angle + rnd(-1.1, 1.1)), 0.75);
      add(from, to, g * 0.2, g * 0.05, detail.twigSides);
      tips.push(to);
      for (let k = 0; k < detail.twigs; k++) {
        const start = from.clone().lerp(to, rnd(0.4, 0.7));
        const tip = start.clone().lerp(inCrown(1, angle + rnd(-1.3, 1.3)), 0.5);
        add(start, tip, g * 0.08, g * 0.02, detail.twigSides);
        tips.push(tip);
      }
    }
  }
  return { limbs, tips };
}

/** Trunk, branch segments and leaf card places of one tree. */
function grow(name, level, seed, budget = Infinity) {
  const tree = SPECIES[name];
  const detail = (tree.cone ? CONE : DETAIL)[level];
  const rnd = random(`${name}${seed}${level}`);
  const [wide, tall] = tree.crown;
  const centre = new Vector3(0, tree.centre, 0);
  /** Half width of the crown at a height. */
  const widthAt = (y) => {
    const t = (y - tree.centre) / tall;
    if (Math.abs(t) > 1) return 0;
    return wide * (tree.cone ? (1 - t) / 2 : Math.sqrt(1 - t * t));
  };
  const inCrown = (reach, towards) => {
    const y = tree.centre + rnd(-0.92, 0.92) * tall;
    // Drawn after the height, as it always was: a conifer's tree stays the one already built.
    const angle = towards ?? rnd(0, Math.PI * 2);
    const r = widthAt(y) * reach;
    return new Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
  };
  const { limbs, tips } = tree.cone
    ? conifer(tree, detail, rnd, widthAt, inCrown)
    : broadleaf(tree, detail, rnd, widthAt, inCrown);
  const leaves = [];
  const half = tree.card * detail.size * 0.5;
  // A card is two triangles, a branch two per side: the cards take what the budget leaves.
  const wood = limbs.reduce((sum, [, , , , sides]) => sum + 2 * sides, 0);
  // Broad leaves gather in clumps round the branch ends, with sky between them; a narrow crown keeps its clumps close.
  const spread = Math.max(0.35, wide * 0.16);
  const cards = Math.min(detail.cards, Math.floor((budget - wood) / 2));
  for (let i = 0; i < cards; i++) {
    // Half of a conifer's cards (four in five of a broadleaf's) gather round branch ends, the rest fill the crown near
    // its surface.
    let at;
    if (tree.cone ? i % 2 : i % 5) {
      const scatter = new Vector3(rnd(-1, 1), rnd(-0.7, 0.7), rnd(-1, 1));
      at = tips[i % tips.length].clone().add(tree.cone ? scatter : scatter.multiplyScalar(spread));
    } else at = inCrown(0.55 + 0.4 * Math.sqrt(rnd()));
    at.y = Math.max(at.y, tree.fork * 0.85);
    const outward = at.clone().sub(centre);
    outward.y *= wide / tall;
    const turn = rnd(0, Math.PI * 2);
    const right = new Vector3(Math.cos(turn), rnd(-0.25, 0.25), Math.sin(turn)).normalize();
    // Needle cards lie flatter and droop outwards, broad leaves hang more upright.
    const up = tree.cone
      ? new Vector3(outward.x, -0.45 * Math.hypot(outward.x, outward.z), outward.z).normalize()
      : new Vector3(rnd(-0.6, 0.6), 1, rnd(-0.6, 0.6)).normalize();
    if (right.clone().cross(up).dot(outward) < 0) right.negate();
    const normal = outward.normalize().addScaledVector(UP, 0.45).normalize();
    leaves.push({ at, right: right.multiplyScalar(half), up: up.multiplyScalar(half), normal });
  }
  return { tree, limbs, leaves };
}

/** A front view of the near tree, drawn flat: the far level shows this on crossed cards. */
async function picture(name, wide, high, seed) {
  const { tree, limbs, leaves } = grow(name, 1, seed);
  const side = 512;
  const [sx, sy] = [side / wide, side / high];
  const at = (p) => [side / 2 + p.x * sx, side - p.y * sy];
  const trunk = limbs.map(([a, b, r0, r1]) => {
    const [ax, ay] = at(a);
    const [bx, by] = at(b);
    return `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${tree.bark}" stroke-width="${(r0 + r1) * sx}" stroke-linecap="round"/>`;
  });
  const size = tree.card * (tree.cone ? CONE : DETAIL)[1].size;
  // Conifer branches are flat layers, so their stamps are squashed and the outline stays a cone.
  const [w, h] = [Math.round(size * sx), Math.round(size * sy * (tree.cone ? 0.4 : 1))];
  const rnd = random(`${name}picture`);
  const stamp = await sharp(await cluster(tree.leaf, rnd))
    .resize(w, h, { fit: 'fill' })
    .png()
    .toBuffer();
  const dim = await sharp(stamp).modulate({ brightness: 0.62 }).png().toBuffer();
  const lit = await sharp(stamp).modulate({ brightness: 0.85 }).png().toBuffer();
  const stamps = [...leaves]
    .sort((a, b) => a.at.z - b.at.z)
    .map((leaf) => {
      const [x, y] = at(leaf.at);
      return {
        input: leaf.at.z < 0 ? dim : lit,
        left: Math.max(0, Math.min(side - w, Math.round(x - w / 2))),
        top: Math.max(0, Math.min(side - h, Math.round(y - h / 2))),
      };
    });
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${trunk.join('')}</svg>`),
  )
    .composite(stamps)
    .png()
    .toBuffer();
}

export default async function make(_, level, { species, seed = '', budget }) {
  const tree = SPECIES[species];
  if (!tree) throw new Error(`no tree species "${species}"`);
  const mesh = builder();
  if (level > 1) {
    const wide = (tree.crown[0] + tree.card) * 2;
    const high = tree.centre + tree.crown[1] + tree.card / 2;
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI) / 3;
      const right = new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(wide / 2);
      const up = new Vector3(0, high / 2, 0);
      mesh.card(
        new Vector3(0, high / 2, 0),
        right,
        up,
        new Vector3(0, 0.75, 0).addScaledVector(right.clone().normalize(), 0.3).normalize(),
        [0, 0, 1, 1],
      );
    }
    return mesh.document(await picture(species, wide, high, seed));
  }
  const { limbs, leaves } = grow(species, level, seed, budget[level]);
  // Bark runs on up the tree: the picture's height is twelve metres of wood.
  const v = (p) => 0.98 - Math.min(1, Math.max(0, p.y / 12)) * 0.96;
  for (const [a, b, r0, r1, sides] of limbs) mesh.tube(a, b, r0, r1, sides, tree.cone ? undefined : [v(a), v(b)]);
  for (const leaf of leaves) mesh.card(leaf.at, leaf.right, leaf.up, leaf.normal);
  // The conifer keeps its dense layers; broad leaves get fewer, larger ones a card, so that each card is a sprig.
  const near = tree.cone ? tree.leaf : { ...tree.leaf, ...tree.near, open: true };
  const { picture: image, relief } = await atlas(near, tree.bark, random(species), false, tree.style);
  return mesh.document(image, false, relief);
}

/**
 * Per level on a phone: foliage lumps of twenty faces (how many, their part of the crown, how rough), cone tiers and
 * their sides, sides of the trunk. Each lump is turned its own way: alike ones line their edges up into one polygon.
 */
const ball = () => new IcosahedronGeometry(1, 0);
const SOLID = [
  { lumps: 36, k: 0.4, rough: 0.2, tiers: 6, around: 10, sides: 8, branches: 4 },
  { lumps: 5, k: 0.62, rough: 0.26, tiers: 3, around: 6, sides: 4 },
  { tiers: 1, around: 4, sides: 3 },
];

/** A shape of three.js as a list of triangle corners, its corners pushed in and out; shared ones move together. */
function corners(geometry, rnd, rough) {
  const at = geometry.getAttribute('position');
  const pushed = new Map();
  return Array.from({ length: at.count }, (_, i) => {
    const p = new Vector3().fromBufferAttribute(at, i);
    const key = p
      .toArray()
      .map((v) => v.toFixed(3))
      .join();
    if (!pushed.has(key)) pushed.set(key, 1 + rnd(-rough, rough));
    return p.multiplyScalar(pushed.get(key));
  });
}

export async function phone(_, level, { species, seed = '' }) {
  const tree = SPECIES[species];
  const detail = SOLID[level];
  const rnd = random(`${species}${seed}solid${level}`);
  const [wide, tall] = tree.crown;
  const centre = new Vector3(0, tree.centre, 0);
  const mesh = builder();
  const lean = new Vector3(rnd(-0.15, 0.15), tree.fork, rnd(-0.15, 0.15));
  // The far crown has no branches under it: its trunk goes right up into it, to a point where the crown is a ball.
  const end = level < 2 || tree.cone ? tree.girth * 0.7 : 0;
  mesh.tube(new Vector3(0, -0.05, 0), level < 2 ? lean : centre, tree.girth, end, detail.sides);
  if (level < 2) mesh.tube(lean, centre, tree.girth * 0.7, tree.girth * 0.2, detail.sides);
  // Lit as a whole crown, not lump by lump: outwards from the middle and a little upwards.
  const normalAt = (p) => p.clone().sub(centre).normalize().addScaledVector(UP, 0.45).normalize();
  const patch = () => {
    const size = level ? 0.7 : 0.42;
    return [rnd(0, 0.75 - size), rnd(0, 0.75 - size), size];
  };
  if (tree.cone) {
    const [low, high] = [tree.centre - tall, tree.centre + tall];
    const step = (high - low) / detail.tiers;
    for (let i = 0; i < detail.tiers; i++) {
      const y = low + step * i;
      const reach = wide * (1 - i / (detail.tiers + 0.6));
      const apex = new Vector3(0, Math.min(high, y + step * 1.7), 0);
      const hub = new Vector3(0, y + step * 0.3, 0);
      const ring = Array.from({ length: detail.around }, (_, j) => {
        const angle = (j / detail.around) * Math.PI * 2 + i;
        const r = reach * rnd(0.85, 1.15);
        return new Vector3(Math.cos(angle) * r, y + rnd(-0.15, 0.15) * step, Math.sin(angle) * r);
      });
      const faces = ring.flatMap((p, j) => [apex, p, ring[(j + 1) % ring.length], hub, p, ring[(j + 1) % ring.length]]);
      mesh.shell(faces, new Vector3(0, y + step * 0.6, 0), normalAt, patch);
    }
  } else if (level === 2) {
    // Twenty faces with the lowest corner cut off: its five faces become three, so the ball stays closed with eighteen,
    // and three are the trunk.
    const shape = ball();
    const first = new Vector3().fromBufferAttribute(shape.getAttribute('position'), 0).normalize();
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(first, new Vector3(0, -1, 0)));
    const points = corners(shape, rnd, 0.12);
    const bottom = points.reduce((a, b) => (b.y < a.y ? b : a));
    const faces = [];
    const rim = [];
    for (let i = 0; i < points.length; i += 3) {
      const face = points.slice(i, i + 3);
      if (!face.some((p) => p.distanceTo(bottom) < 1e-3)) faces.push(...face);
      else
        for (const p of face) if (p.distanceTo(bottom) > 1e-3 && !rim.some((q) => q.distanceTo(p) < 1e-3)) rim.push(p);
    }
    rim.sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
    for (let i = 1; i < rim.length - 1; i++) faces.push(rim[0], rim[i], rim[i + 1]);
    const size = new Vector3(wide, tall, wide);
    mesh.shell(
      // A corner is in several faces: each gets its own copy to scale.
      faces.map((p) => p.clone().multiply(size).add(centre)),
      centre,
      normalAt,
      patch,
    );
  } else {
    // One lump in the middle, the rest around it; a tall crown has tall lumps, but never needles.
    const { k } = detail;
    const size = new Vector3(wide * k, Math.min(tall * k, wide * k * 2.6), wide * k);
    for (let i = 0; i < detail.lumps; i++) {
      const up = i ? 1 - (2 * (i - 0.5)) / (detail.lumps - 1) : 0;
      const ring = Math.sqrt(1 - up * up) * (i ? 1 : 0);
      const angle = i * 2.39996 + rnd(-0.3, 0.3);
      const at = new Vector3(
        Math.cos(angle) * ring * wide * (1 - k),
        tree.centre + up * (tall - size.y),
        Math.sin(angle) * ring * wide * (1 - k),
      );
      const scale = rnd(0.85, 1.15) * (i ? 1 : 1.25);
      // Lumps of a tall crown stay upright: tipped over, they leave gaps in a column.
      const tip = tall > wide * 2 ? 0 : 0.8;
      const turned = ball()
        .rotateY(rnd(0, Math.PI * 2))
        .rotateX(rnd(-tip, tip))
        .rotateZ(rnd(-tip, tip));
      mesh.shell(
        corners(turned, rnd, detail.rough).map((p) => p.multiply(size).multiplyScalar(scale).add(at)),
        at,
        normalAt,
        patch,
      );
      // Branches to lumps spread from the top of the crown to its bottom.
      if (i && i <= (detail.branches ?? 0)) mesh.tube(lean, at, tree.girth * 0.3, tree.girth * 0.08, 3);
    }
  }
  return mesh.document((await atlas(tree.leaf, tree.bark, random(species), true)).picture, true);
}
