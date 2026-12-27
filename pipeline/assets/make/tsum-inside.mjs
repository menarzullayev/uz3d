// Inside TsUM: two shop floors round an atrium with a skylight, two escalators up to the gallery, the departments
// with their goods and signs, carpets and national cloth upstairs. It stands inside the outer model (`tsum.mjs`);
// its frame: x along the glass front, z inwards from it, y = 0 on the ground floor.
// One set of numbers gives both the model and the walk data (`place`).
import sharp from 'sharp';
import * as THREE from 'three';
import { paint } from './ornament.mjs';
import { FACE, surfaces, textured } from './station.mjs';

const HALF = 24;
const DEPTH = { from: 0.6, to: 40 };
const UPPER = 5;
const SLAB = 0.4;
const ROOF = 9.4;
const ATRIUM = { x: 9, from: 12, to: 30 };
/** The escalators: their middle from the axis, half width, and where the bottom stands. */
const ESCALATOR = { x: 4, half: 1, foot: 19 };
const COLUMNS = [-19, -10.2, 10.2, 19].flatMap((x) => [6, 12.5, 21, 29.5, 35].map((z) => [x, z]));
const CLOTHES = ['#c0392b', '#2c5f8a', '#d9a441', '#2e7d5b', '#6c4a8c', '#e6e1d6', '#2b2b2e', '#d86a8f'];
const WHITE = '#e9e6de';
const STEEL = '#9aa0a6';
const WOOD = '#9b6b3f';

/** Rows of clothes: centre x, z and the floor they stand on. */
/** Mannequins: x, z, floor. */
const FIGURES = [
  [-3.4, 3.4, 0],
  [-4.6, 3.4, 0],
  [3.6, 11, 0],
  [-3.6, 11, 0],
  [-13, 21, 0],
  [13, 21, 0],
  [-13, 21, UPPER],
  [-13, 30, UPPER],
  [-2, 10.4, UPPER],
  [2, 10.4, UPPER],
];
const RACKS = [
  ...[-21, -15, 15, 21].flatMap((x) => [15, 18, 24, 27].map((z) => [x, z, 0])),
  ...[-21, -15].flatMap((x) => [15, 18, 24, 27].map((z) => [x, z, UPPER])),
  ...[-6, 0, 6].flatMap((x) => [5, 8].map((z) => [x, z, UPPER])),
];
/** Glass showcases: centre x, z and floor. */
const CASES = [
  ...[-16.5, -13, -7.5, 7.5, 13, 16.5].flatMap((x) => [5, 9].map((z) => [x, z, 0])),
  ...[15, 19, 23, 27].map((z) => [0, z - 0.5, 0]).filter(([, z]) => z < ESCALATOR.foot - 1),
];
/** Stands of goods upstairs and at the back: centre x, z and floor. */
const SHELVES = [
  ...[-18, -12, -6, 0, 6, 12, 18].map((x) => [x, 36.5, 0]),
  ...[15, 18, 24, 27].flatMap((z) => [
    [15, z, UPPER],
    [21, z, UPPER],
  ]),
];
const SIZE = { rack: [2.4, 0.6], case: [2.2, 0.8], shelf: [3, 0.7], desk: [3, 0.9] };
const DESKS = [
  [5.5, 2.6, 0],
  [-12, 33, UPPER],
];

/** The department of national dress upstairs: its rails and figures wear the silk. */
const national = (x, z, y) => y === UPPER && Math.abs(x) <= 6 && z < 12;
/** Silk in place of a flat colour: the shape takes a part of the atlas square of the sheet. */
const silk = (shape, across = 1) => ({
  shape,
  uv: (u, v) => [((3 + u * across) * SHEET.tile) / SHEET.width, ((1 - v) * SHEET.tile) / SHEET.height],
});

function rack(k, x, z, y, i) {
  for (const end of [-1.15, 1.15]) k.box(0.06, 1.55, 0.06, STEEL, [x + end, y, z]);
  k.box(2.36, 0.05, 0.05, STEEL, [x, y + 1.5, z]);
  for (let j = 0; j < 9 && !national(x, z, y); j++)
    k.box(0.14, 0.95 - (j % 3) * 0.12, 0.52, CLOTHES[(i + j * 3) % CLOTHES.length], [
      x - 0.96 + j * 0.24,
      y + 0.55 + (j % 3) * 0.12,
      z,
    ]);
}

function showcase(k, x, z, y, i) {
  k.box(2.2, 0.75, 0.8, WOOD, [x, y, z]);
  k.box(2.2, 0.16, 0.8, '#a9cfe0', [x, y + 0.75, z]);
  k.box(2.26, 0.04, 0.86, STEEL, [x, y + 0.91, z]);
  for (let j = 0; j < 5; j++)
    k.cylinder(0.05, 0.08, 0.16 + ((i + j) % 3) * 0.06, 5, CLOTHES[(i + j) % CLOTHES.length], [
      x - 0.8 + j * 0.4,
      y + 0.95,
      z + (j % 2 ? 0.14 : -0.14),
    ]);
}

function shelf(k, x, z, y, i) {
  for (const end of [-1.47, 1.47]) k.box(0.06, 1.7, 0.7, WOOD, [x + end, y, z]);
  for (let level = 0; level < 4; level++) {
    k.box(2.9, 0.05, 0.68, WOOD, [x, y + 0.15 + level * 0.5, z]);
    for (let j = 0; j < 6 && level < 3; j++)
      k.box(0.3, 0.14 + ((i + j + level) % 3) * 0.08, 0.3, CLOTHES[(i + j * 2 + level) % CLOTHES.length], [
        x - 1.2 + j * 0.48,
        y + 0.2 + level * 0.5,
        z,
      ]);
  }
}

function desk(k, x, z, y) {
  k.box(3, 1.05, 0.9, '#7b5a40', [x, y, z]);
  k.box(3.1, 0.06, 1, WHITE, [x, y + 1.05, z]);
  k.box(0.45, 0.32, 0.1, '#22262b', [x - 0.6, y + 1.11, z]);
  k.text('KASSA', 0.24, '#ffffff', [x, y + 0.72, z - 0.462], FACE['-z']);
}

/** A figure in a dress or a suit, on a round foot. */
function mannequin(k, x, z, y, colour) {
  k.cylinder(0.28, 0.3, 0.06, 10, STEEL, [x, y, z]);
  k.cylinder(0.04, 0.04, 0.7, 5, STEEL, [x, y + 0.06, z]);
  // Under silk the dress is a little narrower, so that it only holds the head up and never shows.
  const under = national(x, z, y) ? 0.008 : 0;
  k.cylinder(0.16 - under, 0.3 - under, 0.55, 8, colour, [x, y + 0.7, z]);
  k.cylinder(0.22 - under, 0.15 - under, 0.45, 8, colour, [x, y + 1.25, z]);
  k.cylinder(0.05, 0.06, 0.1, 6, '#d9b99b', [x, y + 1.7, z]);
  k.cylinder(0.08, 0.11, 0.24, 8, '#d9b99b', [x, y + 1.8, z]);
}

/** A board hung from the ceiling over a department. */
function sign(k, words, x, z, floor, turn = '-z') {
  const top = floor ? ROOF : UPPER - SLAB;
  const y = top - 1;
  const wide = Math.max(2.2, words.length * 0.3 + 0.5);
  for (const u of [-wide / 2 + 0.2, wide / 2 - 0.2]) k.box(0.04, top - y - 0.45, 0.04, STEEL, [x + u, y + 0.45, z]);
  k.box(wide, 0.45, 0.08, '#14406e', [x, y, z]);
  for (const [face, d] of [
    ['-z', -0.052],
    ['+z', 0.052],
  ])
    k.text(words, 0.26, '#ffffff', [x, y + 0.23, z + d], FACE[face === turn ? turn : face]);
}

function floors(k) {
  const { floor } = surfaces(k);
  const tiles = ['#d6d0c3', '#c8c1b2'];
  const size = 2;
  for (let x = -HALF; x < HALF; x += size)
    for (let z = DEPTH.from; z < DEPTH.to - 0.01; z += size)
      floor(x, z, x + size, Math.min(DEPTH.to, z + size), 0, tiles[(Math.round(x / size) + Math.round(z / size)) & 1]);
  // The medallion under the atrium: rings of red and dark stone.
  for (const [r, colour, y] of [
    [2.6, '#7d3f38', 0.012],
    [2.2, '#d6d0c3', 0.024],
    [1.5, '#2f5d62', 0.036],
    [0.7, '#d8b35a', 0.048],
  ])
    k.add(new THREE.CircleGeometry(r, 16), colour, [0, y, 15.5], FACE.up);
  // The upper floor: the four sides of the atrium, seen from above and from below.
  for (const [x0, z0, x1, z1] of [
    [-HALF, DEPTH.from, HALF, ATRIUM.from],
    [-HALF, ATRIUM.to, HALF, DEPTH.to],
    [-HALF, ATRIUM.from, -ATRIUM.x, ATRIUM.to],
    [ATRIUM.x, ATRIUM.from, HALF, ATRIUM.to],
  ]) {
    floor(x0, z0, x1, z1, UPPER, '#cfc8ba');
    floor(x0, z0, x1, z1, UPPER - SLAB, '#dedbd3', 'down');
  }
}

/** The walls, the edge of the upper floor round the atrium, the columns and the glass railing. */
function shell(k) {
  const { wall } = surfaces(k);
  for (const [face, at, from, to] of [
    ['+x', -HALF, DEPTH.from, DEPTH.to],
    ['-x', HALF, DEPTH.from, DEPTH.to],
    ['-z', DEPTH.to, -HALF, HALF],
    ['+z', DEPTH.from, -HALF, HALF],
  ]) {
    wall(face, at, from, to, 0, ROOF, WHITE);
    const on = at + (face[0] === '+' ? 0.012 : -0.012);
    wall(face, on, from, to, 0, 0.25, '#6d665c');
    wall(face, on, from, to, UPPER - SLAB, UPPER + 0.2, '#14406e');
  }
  // The edge of the slab, towards the atrium.
  const { x, from, to } = ATRIUM;
  wall('+x', -x, from, to, UPPER - SLAB, UPPER, '#14406e');
  wall('-x', x, from, to, UPPER - SLAB, UPPER, '#14406e');
  wall('+z', from, -x, x, UPPER - SLAB, UPPER, '#14406e');
  wall('-z', to, -x, x, UPPER - SLAB, UPPER, '#14406e');

  for (const [cx, cz] of COLUMNS) {
    k.box(0.6, ROOF, 0.6, '#cfc9bd', [cx, 0, cz]);
    for (const y of [0, UPPER]) k.box(0.68, 0.14, 0.68, '#6d665c', [cx, y, cz]);
  }

  // Posts and two rails; the way stays open at the head of each escalator.
  const rail = (x0, z0, x1, z1) => {
    const long = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(long / 1.8));
    for (let i = 0; i <= n; i++)
      k.box(0.06, 1.1, 0.06, STEEL, [x0 + ((x1 - x0) * i) / n, UPPER, z0 + ((z1 - z0) * i) / n]);
    const turn = [0, Math.atan2(-(z1 - z0), x1 - x0), 0];
    const mid = [(x0 + x1) / 2, (z0 + z1) / 2];
    k.box(long, 0.07, 0.09, '#4a4d52', [mid[0], UPPER + 1.08, mid[1]], turn);
    k.box(long, 0.34, 0.02, '#a9cfe0', [mid[0], UPPER + 0.35, mid[1]], turn);
  };
  for (const piece of atriumRail()) rail(...piece);
}

/** The railing's runs: x0, z0, x1, z1. */
function atriumRail() {
  const { x, from, to } = ATRIUM;
  const gap = [ESCALATOR.x - ESCALATOR.half, ESCALATOR.x + ESCALATOR.half];
  return [
    [-x, from, x, from],
    [-x, from, -x, to],
    [x, from, x, to],
    [-x, to, -gap[1], to],
    [-gap[0], to, gap[0], to],
    [gap[1], to, x, to],
  ];
}

function escalators(k) {
  const { half, foot } = ESCALATOR;
  const run = ATRIUM.to - foot;
  const steps = 22;
  for (const x of [-ESCALATOR.x, ESCALATOR.x]) {
    for (let i = 0; i < steps; i++) {
      const y = (UPPER * (i + 0.5)) / steps;
      const z = foot + (run * (i + 0.5)) / steps;
      k.box(half * 2 - 0.3, 0.32, run / steps, i % 2 ? '#55585e' : '#666a70', [x, y - 0.32, z]);
      k.box(half * 2 - 0.3, 0.012, 0.06, '#e3b93c', [x, y, z - run / steps / 2 + 0.05]);
    }
    for (const side of [-half + 0.08, half - 0.08]) {
      // The sides: a sloping stringer with the black handrail on it.
      const long = Math.hypot(run, UPPER);
      const slope = Math.atan2(UPPER, run);
      const mid = [x + side, UPPER / 2, foot + run / 2];
      for (const [tall, lift, colour] of [
        [0.75, 0.15, STEEL],
        [0.1, 0.9, '#1d1d20'],
      ]) {
        const bar = new THREE.BoxGeometry(0.14, tall, long).rotateX(-slope);
        k.add(bar, colour, [mid[0], mid[1] + lift, mid[2]]);
      }
      // What carries it at the foot, so that nothing hangs.
      k.box(0.14, 0.6, 0.5, STEEL, [x + side, 0, foot + 0.25]);
    }
  }
}

function goods(k) {
  for (const [i, [x, z, y]] of RACKS.entries()) rack(k, x, z, y, i);
  for (const [i, [x, z, y]] of CASES.entries()) showcase(k, x, z, y, i);
  for (const [i, [x, z, y]] of SHELVES.entries()) shelf(k, x, z, y, i);
  for (const [x, z, y] of DESKS) desk(k, x, z, y);
  for (const [i, [x, z, y]] of FIGURES.entries()) mannequin(k, x, z, y, CLOTHES[(i * 5) % CLOTHES.length]);
  for (const [words, x, z, floor] of [
    ['ATIRLAR', -12, 7, 0],
    ['SOVĞALAR', 12, 7, 0],
    ['KIYIM', -18, 21, 0],
    ['POYABZAL', 18, 21, 0],
    ['TEXNIKA', 0, 34, 0],
    ['MILLIY LIBOSLAR', 0, 6.5, UPPER],
    ['BOLALAR', -18, 21, UPPER],
    ['SPORT', 18, 21, UPPER],
    ['GILAMLAR', 0, 34, UPPER],
  ])
    sign(k, words, x, z, floor);
  // The way in, seen from inside: the frames of the doors.
  for (const u of [-2.2, 0, 2.2]) k.box(0.14, 3, 0.08, STEEL, [u, 0, DEPTH.from + 0.06]);
  k.box(4.54, 0.16, 0.08, STEEL, [0, 3, DEPTH.from + 0.06]);
}

/** One picture for everything that shines or is patterned: a row of five 256 px squares over a row of plain colours. */
const SHEET = { width: 1280, height: 320, tile: 256 };
const PLAIN = { light: [64, 288], day: [192, 288] };

function paintings(defs) {
  const { width, height, tile: t } = SHEET;
  const poly = (points, fill) => `<path d="M${points.map((p) => p.join(' ')).join(' L')} Z" fill="${fill}"/>`;
  const rectangle = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  const diamond = (x, y, a, b, fill) =>
    poly(
      [
        [x - a, y],
        [x, y - b],
        [x + a, y],
        [x, y + b],
      ],
      fill,
    );

  // The skylight: blue glass in a white grid.
  const sky = [rectangle(0, 0, t, t, '#8fc2ea')];
  for (let i = 0; i <= 4; i++) {
    sky.push(rectangle(i * 64 - 3, 0, 6, t, '#f4f6f8'), rectangle(0, i * 64 - 3, t, 6, '#f4f6f8'));
    for (let j = 0; j < 4 && i < 4; j++)
      if ((i + j) % 2) sky.push(rectangle(i * 64 + 3, j * 64 + 3, 58, 58, '#a9d2f1'));
  }

  /** A carpet: a border, a field and rows of medallions. */
  const carpet = (field, border, inner) => {
    const out = [rectangle(0, 0, t, t, border), rectangle(18, 18, t - 36, t - 36, field)];
    for (let x = 14; x < t; x += 20) for (const y of [9, t - 9]) out.push(diamond(x, y, 7, 6, inner));
    for (let y = 30; y < t - 16; y += 20) for (const x of [9, t - 9]) out.push(diamond(x, y, 6, 7, inner));
    for (const y of [72, 128, 184])
      out.push(diamond(128, y, 56, 26, border), diamond(128, y, 38, 17, inner), diamond(128, y, 16, 8, field));
    for (const x of [52, 204])
      for (const y of [46, 100, 156, 210]) out.push(diamond(x, y, 17, 17, inner), diamond(x, y, 8, 8, border));
    return out.join('');
  };

  // Atlas, the national silk, from the library.
  const atlas = rectangle(0, 0, t, t, 'url(#silk)');

  // Television screens: a landscape on each.
  const screens = [rectangle(0, 0, t, t, '#14171b')];
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 3; j++) {
      const [x, y] = [8 + i * 124, 8 + j * 82];
      screens.push(
        rectangle(x, y, 116, 72, '#4aa3df'),
        poly(
          [
            [x, y + 72],
            [x + 40, y + 30],
            [x + 70, y + 55],
            [x + 90, y + 38],
            [x + 116, y + 72],
          ],
          ['#3f8f4f', '#c9821f', '#2f6f62'][(i + j) % 3],
        ),
      );
    }

  const tiles = [
    sky.join(''),
    carpet('#8e2b27', '#1f2a4d', '#e8d9b0'),
    carpet('#1f3d63', '#8e2b27', '#d8b35a'),
    atlas,
    screens.join(''),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>${defs}</defs>
${rectangle(0, 0, width, height, '#ffffff')}
${tiles.map((inner, i) => `<svg x="${i * t}" width="${t}" height="${t}">${inner}</svg>`).join('')}
${rectangle(PLAIN.light[0] - 40, PLAIN.light[1] - 24, 80, 48, '#fffbe8')}
${rectangle(PLAIN.day[0] - 40, PLAIN.day[1] - 24, 80, 48, '#cfe6f6')}
</svg>`;
}

/** The painted pieces: skylight, lamps, shop windows, carpets and silk on the walls, screens. */
function painted() {
  const { width, height, tile } = SHEET;
  const pieces = [];
  const picture = (n) => (u, v) => [((n + u) * tile) / width, ((1 - v) * tile) / height];
  const plain =
    ([x, y]) =>
    () => [x / width, y / height];
  const plane = (w, h, at, face, uv) => {
    const shape = new THREE.PlaneGeometry(w, h);
    const [rx, ry] = FACE[face];
    shape.rotateX(rx).rotateY(ry);
    pieces.push({ shape: shape.translate(...at), uv });
  };
  const { x, from, to } = ATRIUM;
  // The skylight over the atrium, in squares of 3 m.
  for (let a = -x; a < x; a += 3)
    for (let b = from; b < to; b += 3) plane(3, 3, [a + 1.5, ROOF, b + 1.5], 'down', picture(0));
  // Lamps in both ceilings; the upper one is closed round the skylight.
  for (let a = -21; a <= 21; a += 6)
    for (let b = 4; b <= 37; b += 5.5) {
      const overAtrium = Math.abs(a) < x + 1 && b > from - 1 && b < to + 1;
      if (!overAtrium) plane(1.6, 0.5, [a, UPPER - SLAB - 0.012, b], 'down', plain(PLAIN.light));
      if (!overAtrium) plane(1.6, 0.5, [a, ROOF - 0.012, b], 'down', plain(PLAIN.light));
    }
  // The shop windows either side of the doors and the daylight in the doors.
  plane(4.4, 3, [0, 1.5, DEPTH.from + 0.024], '+z', plain(PLAIN.day));
  for (const a of [-18, -12, -6, 6, 12, 18]) plane(4, 2.6, [a, 1.9, DEPTH.from + 0.024], '+z', plain(PLAIN.day));
  // Carpets on the walls upstairs, silk between them.
  for (let i = 0; i < 9; i++)
    plane(3.6, 3.2, [-20 + i * 5, UPPER + 2.2, DEPTH.to - 0.024], '-z', picture(i % 3 === 2 ? 3 : 1 + (i % 2)));
  for (const side of [-1, 1])
    for (let i = 0; i < 6; i++)
      plane(2.6, 3, [side * (HALF - 0.024), UPPER + 2.1, 5 + i * 6], side > 0 ? '-x' : '+x', picture(i % 2 ? 3 : 2));
  // National dress: the hanging gowns of the rails and the figures' dresses.
  for (const [x, z, y] of RACKS.filter((r) => national(...r)))
    for (let j = 0; j < 9; j++) {
      const long = 0.95 - (j % 3) * 0.12;
      const shape = new THREE.BoxGeometry(0.14, long, 0.52).translate(x - 0.96 + j * 0.24, y + 1.5 - long / 2, z);
      pieces.push(silk(shape, 0.5));
    }
  for (const [x, z, y] of FIGURES.filter((f) => national(...f)))
    for (const [top, bottom, long, up] of [
      [0.16, 0.3, 0.55, 0.7],
      [0.22, 0.15, 0.45, 1.25],
    ])
      pieces.push(silk(new THREE.CylinderGeometry(top, bottom, long, 8, 1, true).translate(x, y + up + long / 2, z)));
  // Screens along the back wall downstairs.
  for (const a of [-16, -8, 0, 8, 16]) plane(3, 2, [a, 2.6, DEPTH.to - 0.024], '-z', picture(4));
  return pieces;
}

/** The upper ceiling, round the skylight. */
function ceiling(k) {
  const { floor } = surfaces(k);
  for (const [x0, z0, x1, z1] of [
    [-HALF, DEPTH.from, HALF, ATRIUM.from],
    [-HALF, ATRIUM.to, HALF, DEPTH.to],
    [-HALF, ATRIUM.from, -ATRIUM.x, ATRIUM.to],
    [ATRIUM.x, ATRIUM.from, HALF, ATRIUM.to],
  ])
    floor(x0, z0, x1, z1, ROOF, '#e4e1d9', 'down');
}

export default async function tsumInside(k) {
  floors(k);
  shell(k);
  ceiling(k);
  escalators(k);
  goods(k);
  const doc = k.document();
  const image = await sharp(Buffer.from(paintings(await paint('silk', 'mat-adras', SHEET.tile))))
    .png()
    .toBuffer();
  textured(doc, 'paintings', image, painted());
  return doc;
}

/** The walk data, in city metres: the two floors, the escalators, everything that stops a walker, the door. */
export function place(spec) {
  const turn = THREE.MathUtils.degToRad(spec.heading);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const round = (n) => Math.round(n * 100) / 100 + 0;
  const world = (x, z) => [round(spec.at[0] + cos * x + sin * z), round(spec.at[1] - sin * x + cos * z)];
  const level = (y) => round(spec.ground + y);
  const decks = [];
  /** A floor from z0 at height y0 to z1 at height y1, x0 to x1 wide. */
  const deck = (x0, x1, z0, z1, y0, y1 = y0) => {
    const corner = (x, z, y) => {
      const [wx, wz] = world(x, z);
      return [wx, level(y), wz];
    };
    const [a, b, c, d] = [corner(x0, z0, y0), corner(x1, z0, y0), corner(x1, z1, y1), corner(x0, z1, y1)];
    decks.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const inner = 0.3;
  const [left, right, near, far] = [-HALF + inner, HALF - inner, DEPTH.from + inner, DEPTH.to - inner];
  const { x, from, to } = ATRIUM;
  deck(left, right, near, far, 0);
  deck(left, right, near, from, UPPER);
  deck(left, right, to, far, UPPER);
  deck(left, -x, from, to, UPPER);
  deck(x, right, from, to, UPPER);
  const { half, foot } = ESCALATOR;
  for (const mid of [-ESCALATOR.x, ESCALATOR.x]) deck(mid - half, mid + half, foot, to, 0, UPPER);

  const walls = [];
  const bands = { ground: [-0.5, 2.5], upper: [UPPER - 0.5, UPPER + 2.5], both: [-0.5, UPPER + 2.5] };
  const block = (band, x0, x1, z0, z1) =>
    walls.push({
      y: band.map(level),
      outline: [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ].flatMap(([px, pz]) => world(px, pz)),
    });
  const on = (y) => (y ? bands.upper : bands.ground);
  const thing = ([cx, cz, y], [wide, deep]) => block(on(y), cx - wide / 2, cx + wide / 2, cz - deep / 2, cz + deep / 2);
  block(bands.both, -HALF, HALF, DEPTH.from, near);
  block(bands.both, -HALF, HALF, far, DEPTH.to);
  block(bands.both, -HALF, left, DEPTH.from, DEPTH.to);
  block(bands.both, right, HALF, DEPTH.from, DEPTH.to);
  for (const [cx, cz] of COLUMNS) block(bands.both, cx - 0.34, cx + 0.34, cz - 0.34, cz + 0.34);
  for (const one of RACKS) thing(one, SIZE.rack);
  for (const one of CASES) thing(one, SIZE.case);
  for (const one of SHELVES) thing(one, SIZE.shelf);
  for (const one of DESKS) thing(one, SIZE.desk);
  for (const one of FIGURES) thing(one, [0.6, 0.6]);
  for (const [x0, z0, x1, z1] of atriumRail())
    block(
      bands.upper,
      Math.min(x0, x1) - 0.05,
      Math.max(x0, x1) + 0.05,
      Math.min(z0, z1) - 0.05,
      Math.max(z0, z1) + 0.05,
    );
  for (const mid of [-ESCALATOR.x, ESCALATOR.x]) {
    for (const side of [-half, half]) block(bands.both, mid + side - 0.06, mid + side + 0.06, foot, to);
    // Nobody walks under an escalator where it comes down to head height.
    const low = foot + ((to - foot) * 2) / UPPER;
    // Its band ends below the feet of one who rides the escalator past this spot (2 m up).
    block([-0.5, 1], mid - half, mid + half, low, low + 0.1);
  }

  const [sx, sz] = world(0, -2.2);
  const [ix, iz] = world(0, 6);
  return {
    top: level(ROOF + 1),
    doors: [
      {
        // Out on the street one faces away from the store, inside one faces into it.
        street: { x: sx, z: sz, yaw: round(Math.PI + turn) },
        inside: { x: ix, y: level(0), z: iz, yaw: round(turn) },
      },
    ],
    decks,
    walls,
  };
}
