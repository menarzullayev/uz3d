// Kosmonavtlar metro station: the underground hall, the street entrance and the walk data of the place.
// The hall's frame: x along the platform, z across it, y = 0 on the platform floor. One set of numbers below
// gives both the model and the walk data (`place`), so that what is seen is what is walked.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';

const HALF = 51; // the platform is 102 m, the standard of the Tashkent metro
const EDGE = 5; // platform half-width
const WALL = 9.2; // the walls beyond the tracks
const RAIL = -1.1;
const CEIL = 4.8;
const COLUMN = 3.4; // distance of the two column rows from the axis
const COLUMNS = Array.from({ length: 15 }, (_, i) => -39 + i * 6);
const STAIR = { foot: -44, top: -HALF, up: 4, half: 3 }; // up from the platform's west end
const HIGH = 7; // ceiling of the stair hall and the corridor
const CORRIDOR = { from: -57, to: -HALF, north: -3, south: 23 };
const GATES = [-55.5, -54, -52.5]; // ticket gates across the corridor
const GATE_Z = 12;

/** Six of the portraits, with the photo each is cut from: centre and radius of the disc in pixels. */
const MEDALLIONS = [
  { photo: 'm1', cut: [467, 360, 233], at: [-36, -1] }, // Tsiolkovsky
  { photo: 'm4', cut: [402, 352, 215], at: [0, -1] }, // Tereshkova
  { photo: 'm5', cut: [442, 384, 240], at: [36, -1] }, // Dzhanibekov
  { photo: 'm6', cut: [358, 324, 197], at: [-36, 1] }, // Gagarin
  { photo: 'm2', cut: [498, 362, 259], at: [0, 1] }, // the Intercosmos programme
  { photo: 'm3', cut: [454, 338, 240], at: [36, 1] }, // Komarov
];

// The glazed tiles of the walls: pale at the bottom, turquoise at the name, navy at the top.
const TILES = [
  [RAIL, '#cfe0dc'],
  [0.4, '#a9d2d2'],
  [1.5, '#55a8b8'],
  [2.6, '#2f73b0'],
  [3.6, '#1d3f8c'],
  [CEIL, '#121e55'],
];
function tile(y) {
  const i = Math.max(
    0,
    TILES.findLastIndex(([at]) => at <= y),
  );
  const [from, one] = TILES[i];
  const [to, two] = TILES[i + 1] ?? TILES[i];
  const mix = new THREE.Color(one).lerp(new THREE.Color(two), to > from ? (y - from) / (to - from) : 0);
  return `#${mix.getHexString()}`;
}

/** Turns of a flat shape drawn facing +z. */
const FACE = {
  up: [-Math.PI / 2, 0, 0],
  down: [Math.PI / 2, 0, 0],
  '+x': [0, Math.PI / 2, 0],
  '-x': [0, -Math.PI / 2, 0],
  '+z': [0, 0, 0],
  '-z': [0, Math.PI, 0],
};

function hall(k) {
  /** A level rectangle, seen from above or below. */
  const floor = (x0, z0, x1, z1, y, colour, face = 'up') =>
    k.add(new THREE.PlaneGeometry(x1 - x0, z1 - z0), colour, [(x0 + x1) / 2, y, (z0 + z1) / 2], FACE[face]);
  /** An upright rectangle facing ±x (it runs along z) or ±z (it runs along x). */
  const wall = (face, at, from, to, y0, y1, colour) => {
    const centre = face.endsWith('x') ? [at, (y0 + y1) / 2, (from + to) / 2] : [(from + to) / 2, (y0 + y1) / 2, at];
    k.add(new THREE.PlaneGeometry(to - from, y1 - y0), colour, centre, FACE[face]);
  };

  // The platform: light granite framed with dark, its edge faces, the track beds, rails and sleepers.
  floor(-HALF, -EDGE, HALF, EDGE, 0, '#b9b6ae');
  for (let x = -HALF + 7; x + 10 <= HALF; x += 11)
    for (const [inset, z] of [
      [0, 3],
      [1.6, 1.8],
    ]) {
      const [a, b] = [x + inset, x + 10 - inset];
      for (const side of [-1, 1]) floor(a, side * z - 0.18, b, side * z + 0.18, 0.008, '#3b3b3d');
      for (const end of [a, b - 0.36]) floor(end, -z + 0.18, end + 0.36, z - 0.18, 0.008, '#3b3b3d');
    }
  for (const side of [-1, 1]) {
    const [near, far] = [side * EDGE, side * WALL].sort((a, b) => a - b);
    floor(-HALF, side * EDGE - 0.2 - 0.15, HALF, side * EDGE - 0.2 + 0.15, 0.008, '#4a4946');
    wall(side > 0 ? '+z' : '-z', side * EDGE, -HALF, HALF, RAIL, 0, '#37363a');
    floor(-HALF, near, HALF, far, RAIL, '#2b2724');
    for (let x = -HALF + 0.4; x < HALF - 0.3; x += 0.75)
      floor(x, side * 7.05 - 1.3, x + 0.25, side * 7.05 + 1.3, RAIL + 0.01, '#4b4038');
    for (const rail of [6.3, 7.8]) k.box(HALF * 2, 0.12, 0.08, '#8d8f93', [0, RAIL, side * rail]);

    // The wall across the track: ribbed tiles in a gradient over a dark granite foot.
    const inward = side > 0 ? '-z' : '+z';
    wall(inward, side * WALL, -HALF, HALF, RAIL, RAIL + 0.7, '#2e2d31');
    for (let y = RAIL + 0.7; y < CEIL - 0.01; y += 0.2) {
      const top = Math.min(y + 0.2, CEIL);
      wall(inward, side * WALL, -HALF, HALF, y, top - 0.035, tile(y + 0.1));
      wall(inward, side * WALL, -HALF, HALF, top - 0.035, top, '#0d1638');
    }
    for (const x of [-18, 18]) k.text('КОСМОНАВТЛАР', 0.55, '#2c2016', [x, 2.1, side * (WALL - 0.012)], FACE[inward]);
  }

  // Portraits: blue arcs above, pale below, a bronze rim; the picture itself is added after (see `pictures`).
  for (const { at } of MEDALLIONS) {
    const [x, side] = at;
    const turn = FACE[side > 0 ? '-z' : '+z'];
    const on = (depth) => [x, 2.1, side * (WALL - depth)];
    for (const [from, arcs] of [
      [Math.PI / 6, ['#1c2f86', '#2a55b4', '#3f7fd0']],
      [(Math.PI * 7) / 6, ['#e4f0f4', '#8cc3e2', '#4f9fd6']],
    ])
      for (const [i, colour] of arcs.entries()) {
        const radius = 1.18 + i * 0.16;
        k.add(new THREE.RingGeometry(radius, radius + 0.13, 20, 1, from, (Math.PI * 2) / 3), colour, on(0.014), turn);
      }
    k.add(new THREE.RingGeometry(1.03, 1.19, 32), '#4a3826', on(0.024), turn);
  }

  // Columns: dark green stone with a pale ring under the ceiling.
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN]) {
      k.cylinder(0.31, 0.31, CEIL, 12, '#37604f', [x, 0, z]);
      k.cylinder(0.36, 0.36, 0.14, 12, '#2c2c2e', [x, 0, z]);
      k.cylinder(0.5, 0.36, 0.16, 12, '#d6d4cc', [x, CEIL - 0.16, z]);
    }

  // Ceiling: two pale sides with lamps and round recesses, a raised channel of glass shells in the middle.
  const west = -HALF + 6;
  for (const side of [-1, 1]) {
    const [near, far] = [side * 2.2, side * WALL].sort((a, b) => a - b);
    floor(west, near, HALF, far, CEIL, '#e3e1da', 'down');
    wall(side > 0 ? '-z' : '+z', side * 2.2, west, HALF, CEIL, CEIL + 0.6, '#8f9096');
    for (const x of COLUMNS) k.box(0.18, 0.07, 3, '#fdfbf0', [x + 3, CEIL - 0.07, side * 5.6]);
    for (let x = -36; x <= 36; x += 12) {
      k.add(new THREE.RingGeometry(1.1, 1.35, 20), '#8c8b87', [x, CEIL - 0.012, side * 6.6], FACE.down);
      k.add(new THREE.CircleGeometry(1.1, 20), '#e6e3d8', [x, CEIL - 0.014, side * 6.6], FACE.down);
    }
  }
  floor(west, -2.2, HALF, 2.2, CEIL + 0.6, '#77787f', 'down');
  wall('+x', west, -2.2, 2.2, CEIL, CEIL + 0.6, '#8f9096');
  wall('-x', HALF, -2.2, 2.2, CEIL, CEIL + 0.6, '#8f9096');
  for (let x = west + 0.75; x < HALF - 0.5; x += 1.45)
    for (const [i, z] of [-1.4, 0, 1.4].entries())
      k.turned(
        [
          [0, -0.3],
          [0.4, -0.22],
          [0.66, -0.06],
          [0.72, 0],
        ],
        8,
        i === 1 ? '#f4ecd2' : '#e4dec9',
        [x, CEIL + 0.6, z],
      );

  // The two end walls with the dark tunnel mouths.
  for (const [face, x, inward, top] of [
    ['-x', HALF, -1, CEIL],
    ['+x', -HALF, 1, HIGH],
  ]) {
    wall(face, x, -WALL, -STAIR.half, RAIL, top, '#bdbbb4');
    wall(face, x, STAIR.half, WALL, RAIL, top, '#bdbbb4');
    wall(face, x, -STAIR.half, STAIR.half, RAIL, inward > 0 ? STAIR.up : top, '#bdbbb4');
    for (const [from, to] of [
      [-8.9, -5.3],
      [5.3, 8.9],
    ])
      wall(face, x + inward * 0.012, from, to, RAIL, 2.9, '#07070a');
  }
  k.text('КОСМОНАВТЛАР', 0.6, '#2c2016', [HALF - 0.012, 3.2, 0], FACE['-x']);

  // The stair hall is higher than the platform hall.
  floor(-HALF, -WALL, west, WALL, HIGH, '#e3e1da', 'down');
  wall('-x', west, -WALL, WALL, CEIL, HIGH, '#a9a8a2');
  wall('+z', -WALL, -HALF, west, CEIL, HIGH, '#bdbbb4');
  wall('-z', WALL, -HALF, west, CEIL, HIGH, '#bdbbb4');

  // Solid steps, with a dark balustrade on each side.
  const steps = 23;
  const run = (STAIR.foot - STAIR.top) / steps;
  for (let i = 0; i < steps; i++)
    k.box(run, (STAIR.up * (i + 1)) / steps, STAIR.half * 2 - 0.2, i % 2 ? '#a7a49c' : '#b4b1a9', [
      STAIR.foot - run * (i + 0.5),
      0,
      0,
    ]);
  for (const z of [-STAIR.half - 0.1, STAIR.half - 0.1])
    k.slab(
      [
        [STAIR.top, 0],
        [STAIR.foot, 0],
        [STAIR.foot, 1],
        [STAIR.top, STAIR.up + 1],
      ],
      0.2,
      '#34343a',
      [0, 0, z],
    );

  // The corridor to the street door: marble with a blue band, ticket gates, the way out.
  const { from, to, north, south } = CORRIDOR;
  floor(from, north, to, south, STAIR.up, '#8f8d87');
  floor(from, north, to, south, HIGH, '#d4d2cb', 'down');
  for (const [face, at, a, b] of [
    ['+x', from, north, south],
    ['-x', to, STAIR.half, south],
    ['+z', north, from, to],
    ['-z', south, from, to],
  ]) {
    wall(face, at, a, b, STAIR.up, HIGH, '#dcd9d1');
    wall(face, at + (face[0] === '+' ? 0.012 : -0.012), a, b, STAIR.up + 1.15, STAIR.up + 1.45, '#2a55b4');
  }
  for (let z = 1; z < south; z += 5) k.box(2.4, 0.07, 0.3, '#fdfbf0', [(from + to) / 2, HIGH - 0.07, z]);
  for (const x of GATES) {
    k.box(0.3, 1.05, 1.2, '#a8abb0', [x, STAIR.up, GATE_Z]);
    k.box(0.12, 0.02, 0.12, '#38c060', [x, STAIR.up + 1.05, GATE_Z + 0.45]);
  }
  k.text('KOSMONAVTLAR', 0.42, '#1c2f86', [(from + to) / 2, STAIR.up + 2.2, north + 0.014], FACE['+z']);
  k.text('CHIQISH', 0.4, '#1f7a3c', [from + 0.014, STAIR.up + 2.2, 21], FACE['+x']);
}

/** The street entrance: a marble parapet around the stair, the station's name and the red letter M. Door at 0, 0. */
function street(k) {
  const marble = '#dfded8';
  // The terrain rises a little towards the back: everything starts 35 cm down, on a stone plinth.
  k.box(4, 0.35, 7.4, '#77746d', [0, -0.35, -3.7]);
  for (const x of [-2.2, 2.2]) {
    k.box(0.4, 1.35, 7.4, marble, [x, -0.35, -3.7]);
    k.box(0.46, 0.08, 7.46, '#8f8a82', [x, 1, -3.7]);
  }
  k.box(4, 1.5, 0.4, marble, [0, -0.35, -7.2]);
  k.box(4.06, 0.08, 0.46, '#8f8a82', [0, 1.15, -7.2]);
  k.text('KOSMONAVTLAR', 0.32, '#1d1d20', [0, 0.65, -6.985]);
  k.text('KOSMONAVTLAR', 0.32, '#1d1d20', [0, 0.65, -7.415], FACE['-z']);
  // The ground has no hole: steps drawn darker and darker read as a way down.
  const dark = ['#9c9a94', '#86847f', '#716f6b', '#5d5b58', '#4a4946', '#393836', '#2a2928', '#1d1d1d', '#111111'];
  const step = (z, depth, colour) =>
    k.add(new THREE.PlaneGeometry(4, depth), colour, [0, 0.015, z - depth / 2], FACE.up);
  for (const [i, colour] of dark.entries()) {
    step(-i * 0.77, 0.65, colour);
    step(-i * 0.77 - 0.65, 0.12, '#050505');
  }
  // The pylon with the metro's M.
  k.box(0.5, 0.85, 0.5, '#8a5648', [3.1, -0.35, -6.4]);
  k.box(0.56, 2.6, 0.22, '#1d57a8', [3.1, 0.5, -6.4]);
  k.box(0.8, 0.8, 0.26, '#c4161c', [3.1, 3.1, -6.4]);
  k.text('M', 0.5, '#ffffff', [3.1, 3.5, -6.262]);
  k.text('M', 0.5, '#ffffff', [3.1, 3.5, -6.538], FACE['-z']);
}

/** The portrait discs, textured from the photos of the station; plain bronze where the photos are not at hand. */
async function pictures(doc, assets) {
  const folder = path.join(assets ?? '', 'source', 'photos', 'kosmonavtlar');
  const size = 256;
  const tiles = [];
  for (const [i, { photo, cut }] of MEDALLIONS.entries()) {
    const file = path.join(folder, `${photo}.jpg`);
    if (!assets || !fs.existsSync(file)) continue;
    const [x, y, r] = cut;
    const input = await sharp(file)
      .extract({ left: x - r, top: y - r, width: 2 * r, height: 2 * r })
      .resize(size, size)
      .toBuffer();
    tiles.push({ input, left: (i % 4) * size, top: Math.floor(i / 4) * size });
  }
  if (assets && tiles.length < MEDALLIONS.length)
    console.warn(`kosmonavtlar: ${MEDALLIONS.length - tiles.length} portraits have no photo in ${folder}`);
  const image = await sharp({ create: { width: size * 4, height: size * 2, channels: 3, background: '#6b5640' } })
    .composite(tiles)
    .png()
    .toBuffer();

  const P = [];
  const N = [];
  const UV = [];
  const I = [];
  for (const [i, { at }] of MEDALLIONS.entries()) {
    const [x, side] = at;
    const disc = new THREE.CircleGeometry(1.05, 32);
    disc.rotateY(side > 0 ? Math.PI : 0).translate(x, 2.1, side * (WALL - 0.03));
    const base = P.length / 3;
    P.push(...disc.attributes.position.array);
    N.push(...disc.attributes.normal.array);
    const uv = disc.attributes.uv.array;
    for (let j = 0; j < uv.length; j += 2) UV.push(((i % 4) + uv[j]) / 4, (Math.floor(i / 4) + 1 - uv[j + 1]) / 2);
    for (const j of disc.index.array) I.push(base + j);
  }
  const buffer = doc.getRoot().listBuffers()[0];
  const accessor = (type, array) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const texture = doc.createTexture('portraits').setImage(image).setMimeType('image/png');
  const material = doc.createMaterial('portraits').setBaseColorTexture(texture).setMetallicFactor(0);
  const primitive = doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(P)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(N)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(UV)))
    .setIndices(accessor('SCALAR', new Uint16Array(I)));
  const node = doc.createNode('portraits').setMesh(doc.createMesh('portraits').addPrimitive(primitive));
  doc.getRoot().listScenes()[0].addChild(node);
}

export default async function kosmonavtlar(k, _level, spec, assets) {
  if (spec.part === 'street') return street(k);
  hall(k);
  const doc = k.document();
  await pictures(doc, assets);
  return doc;
}

/**
 * The walk data of the place, in city metres, from the specs of the hall and of the street entrance.
 * `decks` are floor and stair triangles (x, y, z per corner). `walls` are closed outlines x, z, ... that stop one
 * whose feet are between the two heights `y`: floor to ceiling. A door's `street.walls` are the parapet's.
 */
export function place(inside, door) {
  const turn = THREE.MathUtils.degToRad(inside.heading);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const round = (n) => Math.round(n * 100) / 100;
  const frame = (origin) => (x, z) => [round(origin[0] + cos * x + sin * z), round(origin[1] - sin * x + cos * z)];
  const [world, front] = [frame(inside.at), frame(door.at)];
  const decks = [];
  /** A floor from x0 at height y0 to x1 at height y1, z0 to z1 wide. */
  const deck = (x0, x1, z0, z1, y0, y1 = y0) => {
    const corner = (x, z, y) => {
      const [wx, wz] = world(x, z);
      return [wx, round(inside.ground + y), wz];
    };
    const [a, b, c, d] = [corner(x0, z0, y0), corner(x1, z0, y1), corner(x1, z1, y1), corner(x0, z1, y0)];
    decks.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const { foot, top, up, half } = STAIR;
  const { from, to, north, south } = CORRIDOR;
  deck(-HALF, HALF, -EDGE, EDGE, 0);
  deck(top, foot, -half, half, up, 0);
  deck(from, to, north, south, up);

  /** A box in plan that walls feet between `low` and `high` above `base`. */
  const block = (at, base, [low, high], x0, x1, z0, z1) => ({
    y: [round(base + low), round(base + high)],
    outline: [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ].flatMap(([x, z]) => at(x, z)),
  });
  const under = (band) => (x0, x1, z0, z1) => block(world, inside.ground, band, x0, x1, z0, z1);
  const platform = under([-0.5, CEIL]);
  const stair = under([-0.5, up + 3]);
  const corridor = under([up - 0.5, up + 3]);
  const thin = 0.05;
  const edge = EDGE - 0.3;
  const walls = [
    platform(-HALF, HALF, -edge - thin, -edge + thin),
    platform(-HALF, HALF, edge - thin, edge + thin),
    platform(HALF - thin, HALF + thin, -edge, edge),
    platform(-HALF - thin, -HALF + thin, -edge, -half),
    platform(-HALF - thin, -HALF + thin, half, edge),
    ...COLUMNS.flatMap((x) => [-COLUMN, COLUMN].map((z) => platform(x - 0.33, x + 0.33, z - 0.33, z + 0.33))),
    stair(top, foot, -half - thin, -half + thin),
    stair(top, foot, half - thin, half + thin),
    corridor(to - thin, to + thin, half, south),
    corridor(from - thin, from + thin, north, south),
    corridor(from, to, north - thin, north + thin),
    corridor(from, to, south - thin, south + thin),
    ...GATES.map((x) => corridor(x - 0.15, x + 0.15, GATE_Z - 0.6, GATE_Z + 0.6)),
  ];
  const parapet = [
    [-2.4, -2, -7.4, 0],
    [2, 2.4, -7.4, 0],
    [-2.4, 2.4, -7.4, -7],
    [2.85, 3.35, -6.65, -6.15], // the pylon
  ].map((box) => block(front, door.ground, [-1, 2], ...box));

  // Inside one comes out a few steps in from the point under the street door, so that the camera fits behind.
  const [dx, dz] = [door.at[0] - inside.at[0], door.at[1] - inside.at[1]];
  const [u, v] = [cos * dx - sin * dz, sin * dx + cos * dz - 5];
  if (u < from + 0.5 || u > to - 0.5 || v < north + 0.5 || v > south - 0.5)
    throw new Error('the spot inside the door is not in the corridor');
  const [x, z] = door.at.map(round);
  const [ix, iz] = world(u, v);
  const heading = THREE.MathUtils.degToRad(door.heading);
  return {
    // The inside is drawn while the camera is below the highest ceiling: the hall's own height, not the street's,
    // which may lie lower over another part of a hill.
    top: round(inside.ground + HIGH + 0.5),
    doors: [
      {
        // A walker's yaw 0 looks along +z: out on the street one faces away from the stair, inside the station.
        street: { x, z, yaw: round(heading), walls: parapet },
        inside: { x: ix, y: round(inside.ground + up), z: iz, yaw: round(Math.PI + heading) },
      },
    ],
    decks,
    walls,
  };
}
