// Kosmonavtlar metro station: the underground hall, the street entrance and the walk data of the place.
// The hall's frame: x along the platform, z across it, y = 0 on the platform floor. One set of numbers below
// gives both the model and the walk data (`place`), so that what is seen is what is walked.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as THREE from 'three';
import {
  CEIL,
  COLUMN,
  COLUMNS,
  corridor,
  ends,
  FACE,
  HALF,
  platform,
  RAIL,
  stairHall,
  stairs,
  street,
  sun,
  surfaces,
  textured,
  track,
  train,
  WALL,
  WEST,
} from './station.mjs';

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

function hall(k) {
  const { floor, wall } = surfaces(k);

  platform(floor);
  for (const side of [-1, 1]) {
    track(k, floor, wall, side);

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
  const west = WEST;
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

  ends(wall);
  k.text('КОСМОНАВТЛАР', 0.6, '#2c2016', [HALF - 0.012, 3.2, 0], FACE['-x']);

  stairHall(floor, wall);
  stairs(k);
  corridor(k, floor, wall, {
    name: 'KOSMONAVTLAR',
    posters: [
      ['KOSMOS', '#14235c', rocket],
      ['NAVRÖZ', '#2e7d5b', sun],
      ['METRO 1977', '#8c2f2f', train],
    ],
    // Where one stands on the map of the lines.
    stands: [0.55, -0.3],
  });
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

  textured(
    doc,
    'portraits',
    image,
    MEDALLIONS.map(({ at: [x, side] }, i) => ({
      shape: new THREE.CircleGeometry(1.05, 32).rotateY(side > 0 ? Math.PI : 0).translate(x, 2.1, side * (WALL - 0.03)),
      uv: (u, v) => [((i % 4) + u) / 4, (Math.floor(i / 4) + 1 - v) / 2],
    })),
  );
}

export default async function kosmonavtlar(k, _level, spec, assets) {
  if (spec.part === 'street') return street(k, 'KOSMONAVTLAR');
  hall(k);
  const doc = k.document();
  await pictures(doc, assets);
  return doc;
}

function rocket(k, at, turn) {
  const shape = (points, colour) => k.face(points, colour, at(), turn);
  for (const [x, y] of [
    [-0.45, 0.3],
    [0.4, 0.22],
    [-0.3, -0.05],
    [0.46, -0.3],
    [-0.45, -0.38],
    [0.25, 0.4],
  ])
    shape(
      [
        [x - 0.025, y],
        [x, y - 0.025],
        [x + 0.025, y],
        [x, y + 0.025],
      ],
      '#ffe9a8',
    );
  shape(
    [
      [-0.11, -0.2],
      [0.11, -0.2],
      [0.11, 0.18],
      [0, 0.4],
      [-0.11, 0.18],
    ],
    '#e8e6df',
  );
  for (const side of [-1, 1])
    shape(
      [
        [side * 0.11, -0.2],
        [side * 0.24, -0.33],
        [side * 0.11, 0],
      ].sort(() => side),
      '#c4161c',
    );
  shape(
    [
      [-0.07, -0.21],
      [0, -0.45],
      [0.07, -0.21],
    ],
    '#f0902c',
  );
}

export { place } from './station.mjs';
