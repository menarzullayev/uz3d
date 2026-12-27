// Inside the Blue Domes cafe, as a choyxona: painted domes on a beamed ceiling, carved wooden columns round a small
// pool, raised so'ri platforms with their low tables and tea, a samovar, a kazan and a tandir. The outline is the
// cafe's own (spec of lm-blue-domes); y = 0 is the ground outside, the floor lies on the plinth.
import sharp from 'sharp';
import * as THREE from 'three';
import { arch, rect } from '../oriental.mjs';
import { beside, facades, offset, sides } from '../plan.mjs';
import { paint } from './ornament.mjs';
import { textured } from './station.mjs';
import { CARVING, carving, column, SEAT } from './ustun.mjs';

/** The plinth of the cafe's outside ends at 1 m: the floor lies just over it, or the two flicker. */
const FLOOR = 1.02;
/** The cafe's own roof starts at 7 m and hides what is above it: the ceiling and its domes stay below. */
const CEIL = 5;
const RISE = 1.85;
/** The thickness of the wall between the street and the inside. */
const WALL = 0.45;
const WOOD = '#8b5a34';
const DARKWOOD = '#5a3822';
const PLASTER = '#f0e9d8';
const BLUE = '#2f7fb8';
const BRASS = '#c9a04b';
const WHITE = '#f4f1e8';

/** The pool in the middle, under the biggest dome; the columns stand round it. */
const POOL = { at: [1, 0], radius: 1.7 };
const COLUMNS = Array.from({ length: 8 }, (_, i) => {
  const turn = (i + 0.5) * (Math.PI / 4);
  return [POOL.at[0] + 4.9 * Math.sin(turn), POOL.at[1] + 4.9 * Math.cos(turn)];
});
/** The column of the ayvans, so tall that its capital meets the beams 3.4 m up. */
const COLUMN = 3.4 / SEAT;
/** The platforms along the walls, each open towards the pool. */
const TAPCHANS = [
  [4.5, -16.5],
  [8.5, -6],
  [11, -14.5],
  [-12.5, 3.5],
  [10.5, 0],
  [-11.5, -4],
  [-2.5, 11.5],
  [12.5, 5],
  [6.5, 17.5],
  [-8.5, 5],
  [-2, -16.5],
  [-7.5, 10],
];
/** The kitchen corner. */
const COUNTER = [-9, -12.5];
const OVEN = [-4.5, -12.5];
const TANDIR = [-6.8, -13.8];

const towards = ([x, z], [tx, tz] = POOL.at) => Math.atan2(tx - x, tz - z);
/** A point `u` metres to the right and `v` metres forward of one who stands at `at` turned by `turn`. */
const off = ([x, z], turn, u, v) => [
  x + Math.cos(turn) * u + Math.sin(turn) * v,
  z - Math.sin(turn) * u + Math.cos(turn) * v,
];

/** Where the door is: the middle of the facade the cafe's spec names. */
function doorway(spec) {
  const side = facades(spec.outline)[spec.door];
  return { side, at: (out) => beside(side, side.length / 2, out) };
}

function walls(k, spec, windows) {
  const inner = offset(spec.outline, -WALL);
  const door = doorway(spec).at(-WALL);
  for (const side of sides(inner)) {
    const into = [-side.out[0], -side.out[1]];
    const turn = Math.atan2(...into);
    const at = (t, depth, y) => {
      const [x, z] = beside(side, t, -depth);
      return [x, y, z];
    };
    k.face(rect(side.length, CEIL - FLOOR), PLASTER, at(side.length / 2, 0, FLOOR), [0, turn, 0]);
    k.face(rect(side.length, 1.1), BLUE, at(side.length / 2, 0.012, FLOOR), [0, turn, 0]);
    k.face(rect(side.length, 0.1), WHITE, at(side.length / 2, 0.024, FLOOR + 1.1), [0, turn, 0]);
    k.face(rect(side.length, 0.3), '#a9793f', at(side.length / 2, 0.012, CEIL - 0.3), [0, turn, 0]);
    const count = Math.floor(side.length / 3);
    for (let i = 0; i < count; i++) {
      const t = ((i + 0.5) * side.length) / count;
      const [x, z] = beside(side, t, 0);
      if (Math.hypot(x - door[0], z - door[1]) < 2.4) continue;
      k.face(arch(1.5, 1.45, 2.3, 5), BLUE, at(t, 0.012, 2.1), [0, turn, 0]);
      // Every third one lets the daylight in; in the others stands a vase or a jug.
      if (i % 3 === 1) {
        windows.push({ points: arch(1.2, 1.35, 2.05, 5), at: at(t, 0.036, 2.18), turn });
        continue;
      }
      k.face(arch(1.2, 1.35, 2.05, 5), '#cdbd9b', at(t, 0.036, 2.18), [0, turn, 0]);
      k.turned(
        [
          [0, 0],
          [0.09, 0.02],
          [0.17, 0.2],
          [0.06, 0.38],
          [0.09, 0.46],
          [0, 0.46],
        ],
        6,
        i % 2 ? BRASS : BLUE,
        at(t, 0.15, 2.18),
      );
    }
  }
}

function columns(k) {
  for (const [i, from] of COLUMNS.entries()) {
    column(k, 0, [from[0], FLOOR, from[1]], COLUMN);
    const to = COLUMNS[(i + 1) % COLUMNS.length];
    const turn = Math.atan2(to[0] - from[0], to[1] - from[1]);
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const mid = [(from[0] + to[0]) / 2, FLOOR + 3.4, (from[1] + to[1]) / 2];
    k.box(0.22, CEIL - FLOOR - 3.4, long, DARKWOOD, mid, [0, turn, 0]);
  }
}

function pool(k) {
  const [x, z] = POOL.at;
  k.cylinder(POOL.radius, POOL.radius + 0.1, 0.45, 8, '#b7aea0', [x, FLOOR, z]);
  k.add(new THREE.CircleGeometry(POOL.radius - 0.2, 8), '#3f9cc0', [x, FLOOR + 0.462, z], [-Math.PI / 2, 0, 0]);
  k.cylinder(0.08, 0.16, 0.8, 8, '#b7aea0', [x, FLOOR + 0.45, z]);
  k.cylinder(0.4, 0.1, 0.15, 8, '#b7aea0', [x, FLOOR + 1.25, z]);
}

/** Tea for those who sit: a pot, three piyolas, bread and a plate of palov on the low table at height `y`. */
function tea(k, at, turn, y) {
  const put = (u, v) => {
    const [x, z] = off(at, turn, u, v);
    return [x, y, z];
  };
  k.turned(
    [
      [0, 0],
      [0.08, 0.01],
      [0.13, 0.09],
      [0.09, 0.17],
      [0.04, 0.19],
      [0.05, 0.23],
      [0, 0.24],
    ],
    8,
    WHITE,
    put(-0.25, 0.15),
  );
  k.cylinder(
    0.133,
    0.133,
    0.03,
    8,
    '#24509a',
    put(-0.25, 0.15).map((n, i) => (i === 1 ? n + 0.075 : n)),
  );
  for (const [u, v] of [
    [-0.05, 0.3],
    [0.3, 0.28],
    [-0.32, -0.2],
  ])
    k.turned(
      [
        [0, 0],
        [0.035, 0],
        [0.07, 0.06],
      ],
      8,
      WHITE,
      put(u, v),
    );
  k.cylinder(0.15, 0.17, 0.05, 10, '#c98f4a', put(-0.12, -0.18));
  k.cylinder(0.22, 0.18, 0.03, 10, '#24509a', put(0.2, -0.05));
  k.turned(
    [
      [0.17, 0],
      [0.12, 0.06],
      [0, 0.09],
    ],
    8,
    '#d99a2b',
    put(0.2, -0.05).map((n, i) => (i === 1 ? n + 0.03 : n)),
  );
}

/** A raised platform: legs, a rail on three sides, mattresses round a low table. */
/** w, d, then u, v on the platform. */
const MATTRESSES = [
  [2.1, 0.55, 0, -0.75],
  [0.55, 1.45, -0.775, 0.3],
  [0.55, 1.45, 0.775, 0.3],
];

function tapchan(k, at, i) {
  const turn = towards(at);
  // A rug under it; no wider, or its corner would come out through the wall.
  for (const [w, colour, y] of [
    [2.6, '#8e2b27', 0.012],
    [2.45, '#d8b878', 0.024],
    [2.3, '#7c2d2a', 0.036],
  ])
    k.add(new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2), colour, [at[0], FLOOR + y, at[1]], [0, turn, 0]);
  const put = (u, y, v) => {
    const [x, z] = off(at, turn, u, v);
    return [x, FLOOR + y, z];
  };
  const box = (w, h, d, colour, u, y, v) => k.box(w, h, d, colour, put(u, y, v), [0, turn, 0]);
  for (const u of [-1, 1]) for (const v of [-1, 1]) box(0.14, 0.32, 0.14, DARKWOOD, u, 0, v);
  box(2.2, 0.12, 2.2, WOOD, 0, 0.32, 0);
  const cloth = i % 2 ? '#9c2f2a' : '#24509a';
  // Mattresses on the three closed sides, the rail behind them; their silk covers are painted.
  for (const [w, d, u, v] of MATTRESSES) {
    box(w, 0.09, d, cloth, u, 0.44, v);
  }
  for (const u of [-1.05, 1.05]) for (const v of [-1.05, 0, 1.05]) box(0.08, 0.55, 0.08, DARKWOOD, u, 0.44, v);
  box(0.08, 0.55, 0.08, DARKWOOD, 0, 0.44, -1.05);
  box(2.18, 0.08, 0.08, WOOD, 0, 0.92, -1.05);
  for (const u of [-1.05, 1.05]) box(0.08, 0.08, 2.18, WOOD, u, 0.92, 0);
  for (const u of [-0.35, 0.35]) for (const v of [-0.3, 0.3]) box(0.08, 0.24, 0.08, DARKWOOD, u, 0.44, v);
  box(0.95, 0.06, 0.85, '#b5793f', 0, 0.68, 0);
  tea(k, at, turn, FLOOR + 0.74);
}

function kitchen(k) {
  const turn = towards(COUNTER);
  const put = ([x, z], y) => [x, FLOOR + y, z];
  // The counter with the samovar and a row of pots.
  k.box(3, 0.95, 0.8, WOOD, put(COUNTER, 0), [0, turn, 0]);
  k.box(3.1, 0.06, 0.9, '#d6d0c2', put(COUNTER, 0.95), [0, turn, 0]);
  k.turned(
    [
      [0, 0],
      [0.18, 0],
      [0.1, 0.1],
      [0.26, 0.3],
      [0.27, 0.6],
      [0.16, 0.72],
      [0.08, 0.78],
      [0.12, 0.92],
      [0, 0.95],
    ],
    12,
    BRASS,
    put(off(COUNTER, turn, 0.6, 0), 1.01),
  );
  for (const u of [-1, -0.55]) {
    k.turned(
      [
        [0, 0],
        [0.1, 0.01],
        [0.17, 0.14],
        [0.09, 0.26],
        [0, 0.3],
      ],
      8,
      BLUE,
      put(off(COUNTER, turn, u, 0), 1.01),
    );
  }
  // The kazan on its brick oven, full of palov.
  k.box(1.5, 0.8, 1.5, '#a4573a', put(OVEN, 0), [0, towards(OVEN), 0]);
  k.box(0.5, 0.35, 0.02, '#1d1410', put(off(OVEN, towards(OVEN), 0, 0.752), 0.08), [0, towards(OVEN), 0]);
  k.turned(
    [
      [0, 0],
      [0.42, 0.06],
      [0.66, 0.32],
      [0.7, 0.36],
      [0.62, 0.36],
    ],
    12,
    '#2c2a2a',
    put(OVEN, 0.8),
  );
  k.turned(
    [
      [0.62, 0],
      [0.4, 0.1],
      [0, 0.16],
    ],
    12,
    '#d99a2b',
    put(OVEN, 1.12),
  );
  // The clay tandir for bread.
  k.turned(
    [
      [0.62, 0],
      [0.68, 0.45],
      [0.52, 0.9],
      [0.3, 1.1],
      [0.22, 1.1],
    ],
    12,
    '#b98a62',
    put(TANDIR, 0),
  );
  k.add(new THREE.CircleGeometry(0.22, 12), '#1d1410', put(TANDIR, 1.09), [-Math.PI / 2, 0, 0]);
}

/** Red carpets before the door and round the pool. */
function carpets(k, spec) {
  const { side, at } = doorway(spec);
  const turn = Math.atan2(-side.out[0], -side.out[1]);
  const spot = at(-WALL - 3.2);
  for (const [w, d, colour, y] of [
    [2.4, 5.6, '#d8b878', 0.012],
    [2.1, 5.3, '#8e2b27', 0.024],
    [1.1, 4.3, '#b4483a', 0.036],
  ])
    k.add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), colour, [spot[0], FLOOR + y, spot[1]], [0, turn, 0]);
  for (const [r0, r1, colour, y] of [
    [2.1, 3.9, '#8e2b27', 0.012],
    [2.4, 2.6, '#d8b878', 0.024],
    [3.4, 3.6, '#d8b878', 0.024],
  ])
    k.add(new THREE.RingGeometry(r0, r1, 8).rotateX(-Math.PI / 2), colour, [POOL.at[0], FLOOR + y, POOL.at[1]]);
}

/** The door one came in by, and the board over it. */
function door(k, spec) {
  const { side } = doorway(spec);
  const turn = Math.atan2(-side.out[0], -side.out[1]);
  const on = (depth, y, u = 0) => {
    const [x, z] = beside(side, side.length / 2 + u, -WALL - depth);
    return [x, y, z];
  };
  k.face(arch(2.4, 2.1, 3.25, 6), BLUE, on(0.012, FLOOR), [0, turn, 0]);
  k.face(arch(1.9, 1.95, 2.9, 6), DARKWOOD, on(0.036, FLOOR), [0, turn, 0]);
  k.face(rect(0.06, 2.6), '#2c1a10', on(0.048, FLOOR), [0, turn, 0]);
  for (const u of [-0.47, 0.47]) {
    k.face(rect(0.62, 0.8), WOOD, on(0.048, FLOOR + 0.3, u), [0, turn, 0]);
    k.face(rect(0.62, 0.8), WOOD, on(0.048, FLOOR + 1.35, u), [0, turn, 0]);
  }
  for (const u of [-0.16, 0.16]) k.box(0.07, 0.22, 0.07, BRASS, on(0.07, FLOOR + 1.15, u), [0, turn, 0]);
  k.box(2.8, 0.45, 0.1, DARKWOOD, on(0.05, FLOOR + 3.3), [0, turn, 0]);
  k.text('CHOYXONA', 0.28, '#f0d68a', on(0.112, FLOOR + 3.52), [0, turn, 0]);
}

/** One picture for all that is painted: the ceiling over the whole plan, a dome, two so'zana, light and wood. */
const SHEET = { width: 1024, height: 1024, metre: 20, origin: [-16, -20.5], light: [672, 800], wood: [800, 800] };
/** Parts of the sheet under the ceiling's: x, y, width, height. */
const LATTICE = [0, 832, 112, 192];
const CARVED = [128, 832, 96, 192];
const SILK = [240, 832, 384, 192];
/** 0..1 of a shape into a part of the sheet, the picture's y running down. */
const into =
  ([x, y, w, h]) =>
  (u, v) => [(x + u * w) / SHEET.width, (y + v * h) / SHEET.height];

const defs = async () =>
  (
    await Promise.all([
      paint('lattice', 'mat-panjara', 112, { palette: 'window', strap: 0.12 }),
      paint('carving', 'mat-girih', 48, CARVING),
      paint('silk', 'mat-adras', 192),
    ])
  ).join('');

function paintings(patterns) {
  const { width, height, metre } = SHEET;
  const [w, h] = [32 * metre, 41 * metre];
  // The ceiling: beams across, small painted panels between them.
  const ceiling = [`<rect width="${w}" height="${h}" fill="#eadfc2"/>`];
  for (let y = 0, row = 0; y < h; y += 24, row++) {
    ceiling.push(`<rect y="${y}" width="${w}" height="5" fill="#7a4a2a"/>`);
    for (let x = (row % 2) * 12; x < w; x += 24)
      ceiling.push(
        `<path d="M${x + 12} ${y + 7} l7 8 l-7 8 l-7 -8 z" fill="${(x / 24 + row) % 3 < 1 ? '#a83a30' : '#2f6f8f'}"/>`,
      );
  }
  const spot = (cx, cy, r, turn) => [cx + r * Math.cos(turn), cy + r * Math.sin(turn)];
  // A dome: stars in white and gold on deep blue.
  const dome = ['<rect width="384" height="384" fill="#1f5f8f"/>'];
  for (const [r, step, colour, line] of [
    [186, 5, '#f4f1e8', 4],
    [186, 3, '#d8b35a', 3],
    [104, 5, '#f4f1e8', 3],
  ])
    for (let i = 0; i < 16; i++) {
      const [a, b] = [spot(192, 192, r, (i * Math.PI) / 8), spot(192, 192, r, ((i + step) * Math.PI) / 8)];
      dome.push(`<path d="M${a} L${b}" stroke="${colour}" stroke-width="${line}"/>`);
    }
  for (let i = 0; i < 16; i++) {
    const [x, y] = spot(192, 192, i % 2 ? 148 : 122, (i * Math.PI) / 8);
    dome.push(`<circle cx="${x}" cy="${y}" r="9" fill="#7fc4c9"/><circle cx="${x}" cy="${y}" r="4" fill="#d8b35a"/>`);
  }
  dome.push('<circle cx="192" cy="192" r="34" fill="#d8b35a"/><circle cx="192" cy="192" r="20" fill="#a83a30"/>');
  // So'zana: round red flowers on undyed cloth, joined by a vine.
  const suzani = ['<rect width="384" height="384" fill="#efe4cb"/>'];
  for (const half of [0, 192]) {
    suzani.push(`<rect x="${half + 8}" y="8" width="176" height="368" fill="none" stroke="#7c2723" stroke-width="8"/>`);
    suzani.push(
      `<path d="M${half + 40} 30 q120 80 30 160 q-60 90 80 170" fill="none" stroke="#3f6b45" stroke-width="5"/>`,
    );
    for (const [x, y, r] of [
      [96, 92, 52],
      [96, 222, 40],
      [96, 326, 30],
      [46, 158, 16],
      [146, 160, 16],
      [48, 274, 14],
      [144, 268, 14],
    ])
      for (const [s, colour] of [
        [1, '#a8322b'],
        [0.68, '#d8713c'],
        [0.42, '#2c2b55'],
        [0.18, '#d8b35a'],
      ])
        suzani.push(`<circle cx="${half + x}" cy="${y}" r="${r * s}" fill="${colour}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>${patterns}</defs>
<rect width="${width}" height="${height}" fill="#fffaf0"/>
${[
  [LATTICE, 'lattice'],
  [CARVED, 'carving'],
  [SILK, 'silk'],
]
  .map(([[x, y, pw, ph], id]) => `<rect x="${x}" y="${y}" width="${pw}" height="${ph}" fill="url(#${id})"/>`)
  .join('')}
<svg width="${w}" height="${h}">${ceiling.join('')}</svg>
<svg x="640" width="384" height="384">${dome.join('')}</svg>
<svg x="640" y="384" width="384" height="384">${suzani.join('')}</svg>
<rect x="736" y="768" width="288" height="64" fill="#7a4a2a"/>
</svg>`;
}

/** The ceiling with its domes, the windows, the so'zana and the lamp: painted, so that the game leaves them bright. */
async function painted(doc, spec, windows) {
  const { width, height, metre, origin, light, wood } = SHEET;
  const flat =
    ([x, y]) =>
    () => [x / width, y / height];
  const down = (shape, x, y, z) => shape.rotateX(Math.PI / 2).translate(x, y, z);
  const domes = spec.domes.map(([x, z, r]) => ({ x, z, r: r * 0.75 }));
  const around = 24;

  const shape = new THREE.Shape(offset(spec.outline, -WALL).map(([x, z]) => new THREE.Vector2(x, z)));
  for (const { x, z, r } of domes)
    shape.holes.push(
      new THREE.Path(
        Array.from({ length: around }, (_, i) => {
          const turn = (i / around) * Math.PI * 2;
          return new THREE.Vector2(x + r * Math.cos(turn), z + r * Math.sin(turn));
        }),
      ),
    );
  const pieces = [
    {
      shape: down(new THREE.ShapeGeometry(shape), 0, CEIL, 0),
      // A shape's own uv are its x, z in metres.
      uv: (u, v) => [((u - origin[0]) * metre) / width, ((v - origin[1]) * metre) / height],
    },
  ];
  for (const { x, z, r } of domes) {
    const cup = new THREE.RingGeometry(0.01, r, around, 5);
    const p = cup.attributes.position;
    for (let i = 0; i < p.count; i++)
      p.setZ(i, -Math.min(RISE, r * 0.6) * Math.max(0, 1 - (Math.hypot(p.getX(i), p.getY(i)) / r) ** 2) ** 0.6);
    cup.computeVertexNormals();
    pieces.push({ shape: down(cup, x, CEIL, z), uv: (u, v) => [(640 + u * 384) / width, (v * 384) / height] });
    pieces.push({
      shape: down(new THREE.RingGeometry(r - 0.03, r + 0.22, around), x, CEIL - 0.012, z),
      uv: flat(wood),
    });
  }
  // Daylight in the small windows over the niches.
  for (const { points, at, turn } of windows)
    pieces.push({
      shape: new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))))
        .rotateY(turn)
        .translate(...at),
      // A window's own uv are metres: 1.2 across, 2.05 high.
      uv: (u, v) => into(LATTICE)(u / 1.2 + 0.5, 1 - v / 2.05),
    });
  // So'zana on the long walls, between floor and windows.
  const inner = sides(offset(spec.outline, -WALL)).filter((s) => s.length > 8);
  const door = doorway(spec).at(-WALL);
  for (const [i, side] of inner.entries()) {
    // Between two niches, a third of the way along.
    const step = side.length / Math.floor(side.length / 3);
    const [x, z] = beside(side, step * Math.round(side.length / 3 / step), -0.06);
    if (Math.hypot(x - door[0], z - door[1]) < 3) continue;
    const half = i % 2;
    pieces.push({
      shape: new THREE.PlaneGeometry(1.1, 2.2)
        .rotateY(Math.atan2(-side.out[0], -side.out[1]))
        .translate(x, FLOOR + 2.6, z),
      uv: (u, v) => [(640 + (half + u) * 192) / width, (384 + (1 - v) * 384) / height],
    });
  }
  // Silk on the so'ri mattresses, and the carving of the columns.
  for (const at of TAPCHANS) {
    const turn = towards(at);
    for (const [mw, md, u, v] of MATTRESSES) {
      const [w, d] = [mw * 0.82, md * 0.82];
      const [x, z] = off(at, turn, u, v);
      pieces.push({
        shape: new THREE.PlaneGeometry(w, d)
          .rotateX(-Math.PI / 2)
          .rotateY(turn)
          .translate(x, FLOOR + 0.542, z),
        uv: (s, t) => into(SILK)((s * w * 160) / SILK[2], (t * d * 120) / SILK[3]),
      });
    }
  }
  for (const [x, z] of COLUMNS)
    pieces.push(...carving(12, [x, FLOOR, z], COLUMN, (u, h) => into(CARVED)(u, 1 - (h - 0.42) / 3.18)));
  // The lamp that hangs in the big dome: a chain, a brass ring and its lights.
  const [big] = domes;
  const [top, hang] = [CEIL + RISE, 4.3];
  pieces.push({
    shape: new THREE.BoxGeometry(0.06, top - hang, 0.06).translate(big.x, (top + hang) / 2, big.z),
    uv: flat(wood),
  });
  pieces.push({
    shape: new THREE.TorusGeometry(1.1, 0.05, 4, 16).rotateX(Math.PI / 2).translate(big.x, hang, big.z),
    uv: flat(wood),
  });
  for (let i = 0; i < 4; i++) {
    const turn = (i * Math.PI) / 4;
    pieces.push({
      shape: new THREE.BoxGeometry(2.2, 0.04, 0.04).rotateY(turn).translate(big.x, hang, big.z),
      uv: flat(wood),
    });
  }
  for (let i = 0; i < 8; i++) {
    const turn = (i * Math.PI) / 4;
    pieces.push({
      shape: new THREE.SphereGeometry(0.11, 6, 4).translate(
        big.x + 1.1 * Math.sin(turn),
        hang + 0.14,
        big.z + 1.1 * Math.cos(turn),
      ),
      uv: flat(light),
    });
  }
  textured(
    doc,
    'paintings',
    await sharp(Buffer.from(paintings(await defs())))
      .png()
      .toBuffer(),
    pieces,
  );
}

export default async function bluedomesInside(k, _level, spec) {
  const windows = [];
  // The floor is the top of the plinth; what is under it cannot be seen.
  k.prism(offset(spec.outline, -WALL), 0, FLOOR, '#a07c55');
  walls(k, spec, windows);
  door(k, spec);
  carpets(k, spec);
  columns(k);
  pool(k);
  for (const [i, at] of TAPCHANS.entries()) tapchan(k, at, i);
  kitchen(k);
  const doc = k.document();
  await painted(doc, spec, windows);
  return doc;
}

/** The walk data, in city metres; `spec` carries the cafe's outline and its door. */
export function place(spec) {
  const round = (n) => Math.round(n * 100) / 100 + 0;
  const world = ([x, z]) => [round(spec.at[0] + x), round(spec.at[1] + z)];
  const level = (y) => round(spec.ground + y);
  const inner = offset(spec.outline, -WALL);

  const points = inner.map(([x, z]) => new THREE.Vector2(x, z));
  const decks = THREE.ShapeUtils.triangulateShape(points, []).flatMap((triangle) =>
    triangle.flatMap((i) => {
      const [x, z] = world(inner[i]);
      return [x, level(FLOOR), z];
    }),
  );

  const band = [level(FLOOR - 0.5), level(FLOOR + 2.5)];
  const fence = (corners, y = band) => ({ y, outline: corners.flatMap(world) });
  /** A box `w` wide and `d` deep standing at `at`, turned by `turn`. */
  const block = (at, turn, w, d) =>
    fence(
      [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ].map(([u, v]) => off(at, turn, u, v)),
    );
  const round8 = (at, radius) => fence(Array.from({ length: 8 }, (_, i) => off(at, (i * Math.PI) / 4, 0, radius)));
  const walls = [
    ...sides(inner).map((side) =>
      fence([
        beside(side, -0.05, 0.05),
        beside(side, side.length + 0.05, 0.05),
        beside(side, side.length + 0.05, -0.05),
        beside(side, -0.05, -0.05),
      ]),
    ),
    ...COLUMNS.map((at) => block(at, 0, 0.5, 0.5)),
    round8(POOL.at, POOL.radius + 0.1),
    ...TAPCHANS.map((at) => block(at, towards(at), 2.25, 2.25)),
    block(COUNTER, towards(COUNTER), 3.1, 0.9),
    block(OVEN, towards(OVEN), 1.5, 1.5),
    round8(TANDIR, 0.7),
  ];

  const { side, at } = doorway(spec);
  const [x, z] = world(at(2.4));
  const [ix, iz] = world(at(-WALL - 1));
  const yaw = Math.atan2(side.out[0], side.out[1]);
  // The steps up the plinth are solid from the street: one stops before them.
  const steps = fence(
    [
      [-1.6, 0],
      [1.6, 0],
      [1.6, 1.8],
      [-1.6, 1.8],
    ].map(([u, out]) => beside(side, side.length / 2 + u, out)),
    [level(-1), level(2)],
  );
  return {
    top: level(CEIL + 0.5),
    doors: [
      {
        street: { x, z, yaw: round(yaw), walls: [steps] },
        inside: { x: ix, y: level(FLOOR), z: iz, yaw: round(yaw + Math.PI) },
      },
    ],
    decks,
    walls,
  };
}
