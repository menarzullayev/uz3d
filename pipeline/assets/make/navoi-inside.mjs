// Inside the Navoiy theatre: the foyer with its columns and paintings, the Buxoro hall (white carved plaster on
// mirror) and the Xiva hall (turquoise patterns) beside it, and the auditorium with its rows, two tiers of boxes,
// the stage and the great chandelier. Its frame is the portico's (`navoi.mjs`): +z out to the square, y = 0 the
// ground. One set of numbers gives both the model and the walk data (`place`).
import sharp from 'sharp';
import * as THREE from 'three';
import { surfaces, textured } from './station.mjs';

/** The floor: just over the plinth of the portico. */
const F = 1.65;
const FOYER = { half: 14, front: 4.2, back: -22, ceil: F + 9 };
const DOOR = { half: 3.5, top: F + 6 };
const SIDE = { out: 21, from: -10, to: -21, ceil: F + 5.5 };
/** The openings from the foyer into the side halls, and those into the auditorium: middle and half width. */
const ARCHES = [-11.8, -15.5, -19.2].map((z) => [z, 1.3]);
const DOORS = [-6.5, 0, 6.5].map((x) => [x, 1.4]);
const HALL = { half: 17, back: -22.3, end: -56, ceil: F + 13 };
const STAGE = { front: -45, y: F + 1.2, half: 10 };
const COLUMNS = [-8, 8].flatMap((x) => [-3, -10, -17].map((z) => [x, z]));
/** The two banks of seats in the stalls, and the rows' z. */
const BANKS = [
  [-11.5, -1.3],
  [1.3, 11.5],
];
const ROWS = Array.from({ length: 14 }, (_, i) => -26 - i * 1.15);
const BOXES = [F + 3.6, F + 7.4];
const BENCHES = [-1, 1].map((s) => [s * 18, -15.5]);
/** The steps from the square up to the door; the square is about a metre above the model's ground. */
const STEPS = { half: 6, from: 7, to: 8.7, foot: 0.95 };

const MARBLE = '#e8e2d4';
const CREAM = '#efe6cf';
const DADO = '#b9a98c';
const GOLD = '#d4a84a';
const RED = '#8c1f2b';
const DEEP = '#6d1621';
const WOOD = '#6b4226';
const CRYSTAL = '#fff1c4';
const MIRROR = '#9fb2b8';
const KHIVA = '#17567a';

/** A wall along `from..to` with openings: [middle, half width] each, `top` high; above them it runs on. */
function pierced(wall, face, at, from, to, y0, y1, colour, openings, top) {
  let start = from;
  for (const [middle, half] of [...openings].sort((a, b) => a[0] - b[0])) {
    wall(face, at, start, middle - half, y0, y1, colour);
    wall(face, at, middle - half, middle + half, top, y1, colour);
    start = middle + half;
  }
  wall(face, at, start, to, y0, y1, colour);
}

function chandelier(k, x, y, z, size, hang) {
  k.cylinder(0.06, 0.06, hang - y - 2.1 * size, 4, GOLD, [x, y + 2.1 * size, z]);
  k.turned(
    [
      [0.01, 0],
      [0.25, 0.1],
      [0.8, 0.45],
      [1.35, 0.95],
      [1.4, 1.15],
      [1.0, 1.3],
      [0.35, 1.5],
      [0.2, 2.1],
      [0.01, 2.2],
    ].map(([r, h]) => [r * size || 0.01, h * size]),
    16,
    CRYSTAL,
    [x, y, z],
  );
  for (const [r, h] of [
    [1.42, 1.1],
    [0.85, 0.48],
  ])
    k.add(new THREE.TorusGeometry(r * size, 0.05 * size, 4, 24), GOLD, [x, y + h * size, z], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const [cx, cz] = [x + Math.cos(a) * 1.75 * size, z + Math.sin(a) * 1.75 * size];
    k.cylinder(0.16 * size, 0.1 * size, 0.35 * size, 6, CRYSTAL, [cx, y + 1.0 * size, cz]);
    k.tube(
      [
        [x + Math.cos(a) * 1.3 * size, y + 1.0 * size, z + Math.sin(a) * 1.3 * size],
        [cx, y + 1.0 * size, cz],
      ],
      [0.035 * size, 0.035 * size],
      3,
      GOLD,
    );
  }
}

function foyer(k, floor, wall) {
  const { half, front, back, ceil } = FOYER;
  floor(-half, back, half, front, F, MARBLE);
  for (const [w, colour, lift] of [
    [5, DADO, 0.012],
    [4.4, MARBLE, 0.024],
    [2.6, RED, 0.036],
  ])
    floor(-w, -10 - w, w, -10 + w, F + lift, colour);
  pierced(wall, '-z', front, -half, half, F, ceil, CREAM, [[0, DOOR.half]], DOOR.top);
  pierced(wall, '+x', -half, back, front, F, ceil, CREAM, ARCHES, F + 3.8);
  pierced(wall, '-x', half, back, front, F, ceil, CREAM, ARCHES, F + 3.8);
  pierced(wall, '+z', back, -half, half, F, ceil, CREAM, DOORS, F + 3.6);
  floor(-half, back, half, front, ceil, CREAM, 'down');
  // Dado and gilded cornice, a centimetre or two proud of the walls.
  for (const [y0, y1, colour] of [
    [F, F + 1.1, DADO],
    [ceil - 0.5, ceil - 0.2, GOLD],
  ]) {
    pierced(wall, '-z', front - 0.02, -half, half, y0, y1, colour, y0 === F ? [[0, DOOR.half]] : [], y1);
    for (const [face, x] of [
      ['+x', -half + 0.02],
      ['-x', half - 0.02],
    ])
      pierced(wall, face, x, back, front, y0, y1, colour, y0 === F ? ARCHES : [], y1);
    pierced(wall, '+z', back + 0.02, -half, half, y0, y1, colour, y0 === F ? DOORS : [], y1);
  }
  for (const [openings, top] of [
    [ARCHES, F + 3.8],
    [DOORS, F + 3.6],
  ])
    for (const [middle, w] of openings)
      if (openings === DOORS) k.box(w * 2 + 0.3, 0.18, 0.4, GOLD, [middle, top, back - 0.15]);
      else for (const x of [-half + 0.05, half - 0.05]) k.box(0.12, 0.18, w * 2 + 0.3, GOLD, [x, top, middle]);
  for (const [x, z] of COLUMNS) {
    k.box(1.1, 0.35, 1.1, DADO, [x, F, z]);
    k.box(0.8, ceil - F - 0.95, 0.8, MARBLE, [x, F + 0.35, z]);
    k.box(0.96, 0.2, 0.96, GOLD, [x, ceil - 0.6, z]);
    k.box(1.2, 0.4, 1.2, CREAM, [x, ceil - 0.4, z]);
  }
  k.text('BUXORO ZALI', 0.45, WOOD, [-half + 0.012, F + 4.5, -15.5], [0, Math.PI / 2, 0]);
  k.text('XIVA ZALI', 0.45, WOOD, [half - 0.012, F + 4.5, -15.5], [0, -Math.PI / 2, 0]);
  chandelier(k, 0, F + 5.8, -10, 1.2, ceil);
}

/** The two side halls, left and right of one who comes in. */
function sides(k, floor, wall) {
  const { out, from, to, ceil } = SIDE;
  for (const s of [-1, 1]) {
    const inner = s * FOYER.half;
    const [x0, x1] = [inner, s * out].sort((a, b) => a - b);
    const colour = s < 0 ? MIRROR : KHIVA;
    floor(x0, to, x1, from, F, s < 0 ? MARBLE : WOOD);
    floor(x0 + 0.8, to + 0.8, x1 - 0.8, from - 0.8, F + 0.012, s < 0 ? RED : '#1f6f66');
    floor(x0, to, x1, from, ceil, CREAM, 'down');
    wall(s < 0 ? '+x' : '-x', s * out, to, from, F, ceil, colour);
    wall('-z', from, x0, x1, F, ceil, colour);
    wall('+z', to, x0, x1, F, ceil, colour);
    // The back of the foyer's wall, seen from inside the hall.
    pierced(wall, s < 0 ? '-x' : '+x', inner + s * 0.3, to, from, F, ceil, colour, ARCHES, F + 3.8);
    chandelier(k, s * 17.5, ceil - 2, -15.5, 0.6, ceil);
  }
  for (const [x, z] of BENCHES) {
    k.box(0.9, 0.35, 3, WOOD, [x, F, z]);
    k.box(0.96, 0.15, 3.06, RED, [x, F + 0.35, z]);
  }
}

function auditorium(k, floor, wall) {
  const { half, back, end, ceil } = HALL;
  floor(-half, STAGE.front, half, back, F, WOOD);
  floor(-1.1, STAGE.front + 1.6, 1.1, back, F + 0.012, RED);
  pierced(wall, '-z', back, -half, half, F, ceil, DEEP, DOORS, F + 3.6);
  wall('+x', -half, end, back, F, ceil, DEEP);
  wall('-x', half, end, back, F, ceil, DEEP);
  floor(-half, end, half, back, ceil, CREAM, 'down');
  for (const x of [-half + 0.02, half - 0.02]) wall(x < 0 ? '+x' : '-x', x, end, back, ceil - 0.6, ceil - 0.25, GOLD);

  for (const [left, right] of BANKS) {
    const [mid, wide] = [(left + right) / 2, right - left];
    for (const z of ROWS) {
      k.box(wide, 0.36, 0.08, '#2e1a14', [mid, F, z]);
      k.box(wide, 0.1, 0.5, RED, [mid, F + 0.36, z]);
      const seats = 17;
      for (let i = 0; i < seats; i++)
        k.box(wide / seats - 0.08, 0.55, 0.1, RED, [left + ((i + 0.5) * wide) / seats, F + 0.46, z + 0.3]);
    }
  }

  // Two tiers of boxes round the sides and the back: a floor, a gilded front, red partitions.
  const deep = 2.2;
  for (const y of BOXES) {
    for (const s of [-1, 1]) {
      const [from, to] = [STAGE.front + 1.5, back];
      const [mid, long] = [(from + to) / 2, to - from];
      k.box(deep, 0.22, long, CREAM, [s * (half - deep / 2), y - 0.22, mid]);
      k.box(0.14, 0.95, long, GOLD, [s * (half - deep), y - 0.1, mid]);
      k.box(0.18, 0.12, long, RED, [s * (half - deep), y + 0.85, mid]);
      for (let z = from + 1; z < to - 2; z += 3.4) {
        k.box(deep, 2.6, 0.12, RED, [s * (half - deep / 2), y, z]);
        k.box(0.16, 2.6, 0.16, GOLD, [s * (half - deep), y, z]);
      }
    }
    const across = (half - deep) * 2;
    k.box(across, 0.22, deep, CREAM, [0, y - 0.22, back - deep / 2]);
    k.box(across, 0.95, 0.14, GOLD, [0, y - 0.1, back - deep]);
    k.box(across, 0.12, 0.18, RED, [0, y + 0.85, back - deep]);
    for (const x of [-11, -5.5, 0, 5.5, 11]) k.box(0.12, 2.6, deep, RED, [x, y, back - deep / 2]);
  }

  // The stage: the orchestra pit before it, the gilded frame, the curtain drawn to both sides.
  const { front, y, half: open } = STAGE;
  floor(-open, front, open, front + 1.5, F + 0.012, '#141013');
  k.box(open * 2, 0.9, 0.12, WOOD, [0, F, front + 1.5]);
  k.box(open * 2 + 2, y - F, front - end, WOOD, [0, F, (front + end) / 2]);
  floor(-open - 1, end, open + 1, front, y + 0.012, '#8a5a34');
  for (const s of [-1, 1]) {
    k.box(1, 8.8, 0.8, GOLD, [s * (open + 0.5), y, front - 0.2]);
    wall('+z', front - 0.4, ...[s * (open + 1), s * half].sort((a, b) => a - b), F, ceil, CREAM);
    for (let i = 0; i < 10; i++)
      k.box(0.42, 7.6 - (i % 2) * 0.05, 0.25 + (i % 2) * 0.22, i % 2 ? RED : DEEP, [
        s * (open - 0.25 - i * 0.4),
        y,
        front - 0.9,
      ]);
  }
  k.box(open * 2 + 2, 1, 0.8, GOLD, [0, y + 8.8, front - 0.2]);
  wall('+z', front - 0.4, -open - 1, open + 1, y + 9.8, ceil, CREAM);
  for (let i = 0; i < 25; i++)
    k.box(0.8, 1.3 + (i % 2) * 0.35, 0.2, i % 2 ? RED : DEEP, [
      -9.6 + i * 0.8,
      y + 8.8 - 1.3 - (i % 2) * 0.35,
      front - 0.75,
    ]);
  k.box(open * 2, 0.14, 0.24, GOLD, [0, y + 8.66, front - 0.75]);
  wall('+z', end, -half, half, F, ceil, '#1a1220');

  chandelier(k, 0, ceil - 4.6, -33, 1.9, ceil);
}

/** One picture for the carved walls, the paintings, the ceiling rose and the stage's backdrop. */
const SHEET = {
  size: 1024,
  bukhara: { x: 0, y: 0, width: 256, height: 384 },
  khiva: { x: 256, y: 0, width: 256, height: 384 },
  panel: { x: 512, y: 0, width: 256, height: 384 },
  rose: { x: 0, y: 384, width: 512, height: 512 },
  mural: { x: 512, y: 384, width: 512, height: 320 },
  backdrop: { x: 512, y: 704, width: 512, height: 256 },
};

function paintings() {
  const poly = (points, fill, stroke = 'none', w = 0) =>
    `<path d="M${points.map((p) => p.join(' ')).join(' L')} Z" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const star = (x, y, outer, inner, turn = 0, n = 8) =>
    Array.from({ length: n * 2 }, (_, i) => {
      const r = i % 2 ? inner : outer;
      const a = (i * Math.PI) / n + turn;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });
  const within = (box, inner) =>
    `<svg x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}">${inner}</svg>`;
  const rect = (x, y, w, h, fill, extra = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
  const pointed = (x, y, w, h) =>
    `M${x} ${y + h} V${y + h * 0.36} Q${x} ${y + h * 0.1} ${x + w / 2} ${y} Q${x + w} ${y + h * 0.1} ${x + w} ${y + h * 0.36} V${y + h} Z`;

  /** A carved panel: a lattice of eight-pointed stars inside a pointed arch. */
  const carved = (ground, cut, light, heart) => {
    const { width: w, height: h } = SHEET.panel;
    const stars = [];
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 5; col++) {
        const [x, y] = [28 + col * 50, 70 + row * 46];
        stars.push(poly(star(x, y, 27, 17, Math.PI / 8), cut, light, 3), poly(star(x, y, 11, 6), heart));
      }
    return `${rect(0, 0, w, h, ground)}<clipPath id="a${cut.slice(1)}${heart.slice(1)}"><path d="${pointed(18, 18, w - 36, h - 36)}"/></clipPath>
<g clip-path="url(#a${cut.slice(1)}${heart.slice(1)})">${stars.join('')}</g>
<path d="${pointed(18, 18, w - 36, h - 36)}" fill="none" stroke="${light}" stroke-width="12"/>
<path d="${pointed(6, 4, w - 12, h - 10)}" fill="none" stroke="${cut}" stroke-width="5"/>`;
  };

  const rose = [rect(0, 0, 512, 512, '#efe6cf')];
  rose.push('<circle cx="256" cy="256" r="246" fill="none" stroke="#c49a3f" stroke-width="12"/>');
  for (const [r, inner, turn, fill] of [
    [236, 180, 0, '#e2d3ab'],
    [186, 136, Math.PI / 16, '#c49a3f'],
    [146, 112, 0, '#efe6cf'],
    [108, 70, Math.PI / 16, '#8c1f2b'],
    [66, 40, 0, '#d4a84a'],
  ])
    rose.push(poly(star(256, 256, r, inner, turn, 16), fill, '#a8863a', 4));

  // A garden under a blue sky, after the poems: hills, cypresses, a dome, a tree in blossom.
  const { width: mw, height: mh } = SHEET.mural;
  const cypress = (x, y, s) => `<ellipse cx="${x}" cy="${y - 60 * s}" rx="${15 * s}" ry="${68 * s}" fill="#24503f"/>`;
  const mural = [
    rect(0, 0, mw, mh, '#c49a3f'),
    `<clipPath id="m"><path d="${pointed(16, 12, mw - 32, mh - 24)}"/></clipPath><g clip-path="url(#m)">`,
    rect(0, 0, mw, mh, '#8fc3d4'),
    '<circle cx="390" cy="86" r="30" fill="#f6e7b0"/>',
    '<path d="M0 220 Q120 130 250 205 T512 190 V320 H0 Z" fill="#c8a46a"/>',
    '<path d="M0 260 Q160 205 320 250 T512 240 V320 H0 Z" fill="#7d9a52"/>',
    rect(206, 150, 100, 84, '#e6d3ac'),
    '<path d="M216 152 Q206 96 256 66 Q306 96 296 152 Z" fill="#2f8f95"/>',
    `<path d="${pointed(238, 172, 36, 62)}" fill="#5a3a2a"/>`,
    cypress(96, 270, 1.1),
    cypress(132, 264, 0.8),
    cypress(440, 278, 1.2),
    '<path d="M360 296 Q352 240 372 210" stroke="#5a3a2a" stroke-width="9" fill="none"/>',
  ];
  for (let i = 0; i < 46; i++) {
    const a = i * 2.4;
    const r = 6 * Math.sqrt(i);
    mural.push(
      `<circle cx="${372 + r * Math.cos(a)}" cy="${196 + r * Math.sin(a) * 0.7}" r="7" fill="${i % 3 ? '#f3d4dc' : '#d9788f'}"/>`,
    );
  }
  mural.push('</g>', `<path d="${pointed(16, 12, mw - 32, mh - 24)}" fill="none" stroke="#f3e3b4" stroke-width="7"/>`);

  // The backdrop: an old town at night.
  const night = [rect(0, 0, 512, 256, '#1c2a55'), '<circle cx="400" cy="60" r="26" fill="#f4eec9"/>'];
  for (let i = 0; i < 60; i++) night.push(rect((i * 137) % 508, (i * 59) % 150, 3, 3, '#f4eec9'));
  night.push(rect(0, 196, 512, 60, '#0d1230'));
  for (const [x, w, h] of [
    [30, 70, 50],
    [120, 110, 90],
    [250, 60, 40],
    [330, 90, 70],
    [440, 60, 48],
  ])
    night.push(
      rect(x, 200 - h * 0.6, w, h * 0.6, '#0d1230'),
      `<path d="M${x + w * 0.2} ${200 - h * 0.6} Q${x + w * 0.1} ${200 - h} ${x + w / 2} ${200 - h * 1.35} Q${x + w * 0.9} ${200 - h} ${x + w * 0.8} ${200 - h * 0.6} Z" fill="#0d1230"/>`,
      rect(x + w * 0.42, 200 - h * 0.4, w * 0.16, h * 0.28, '#e8b04a'),
    );

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET.size}" height="${SHEET.size}">
${rect(0, 0, SHEET.size, SHEET.size, '#efe6cf')}
${within(SHEET.bukhara, carved('#9fb2b8', '#f4f2ea', '#ffffff', '#c9d6da'))}
${within(SHEET.khiva, carved('#17567a', '#2f9ea6', '#e9f4f2', '#d4a84a'))}
${within(SHEET.panel, carved('#efe6cf', '#e2d3ab', '#c49a3f', '#8c1f2b'))}
${within(SHEET.rose, rose.join(''))}${within(SHEET.mural, mural.join(''))}${within(SHEET.backdrop, night.join(''))}
</svg>`;
}

/** The painted pieces, which the game leaves bright. */
function painted() {
  const pieces = [];
  /** A w by h picture from the sheet, turned to face a way, its middle at x, y, z. */
  const hang = (name, w, h, x, y, z, turn = 0) => {
    const box = SHEET[name];
    pieces.push({
      shape: new THREE.PlaneGeometry(w, h).rotateY(turn).translate(x, y, z),
      uv: (u, v) => [(box.x + u * box.width) / SHEET.size, (box.y + (1 - v) * box.height) / SHEET.size],
    });
  };
  const lay = (name, w, x, y, z) => {
    const box = SHEET[name];
    pieces.push({
      shape: new THREE.PlaneGeometry(w, w).rotateX(Math.PI / 2).translate(x, y, z),
      uv: (u, v) => [(box.x + u * box.width) / SHEET.size, (box.y + (1 - v) * box.height) / SHEET.size],
    });
  };
  const [right, left, back] = [Math.PI / 2, -Math.PI / 2, Math.PI];
  // The foyer: carved panels between the openings, three paintings over the doors.
  for (const z of [-6.8, 0.2]) {
    hang('panel', 3, 4.6, -FOYER.half + 0.04, F + 3.8, z, right);
    hang('panel', 3, 4.6, FOYER.half - 0.04, F + 3.8, z, left);
  }
  for (const x of [-9, 9]) hang('panel', 3, 4.6, x, F + 3.8, FOYER.front - 0.04, back);
  for (const x of [-11.4, 11.4]) hang('panel', 3, 4.6, x, F + 3.8, FOYER.back + 0.04);
  for (const x of [-6.5, 0, 6.5]) hang('mural', 5.6, 3.5, x, F + 6.2, FOYER.back + 0.05);
  // The side halls, carved from floor to ceiling.
  for (const [s, name, turn] of [
    [-1, 'bukhara', right],
    [1, 'khiva', left],
  ]) {
    for (const z of [-12, -15.5, -19]) hang(name, 3, 4.5, s * (SIDE.out - 0.02), F + 2.75, z, turn);
    for (const x of [15.9, 19.1]) {
      hang(name, 3, 4.5, s * x, F + 2.75, SIDE.from - 0.02, back);
      hang(name, 3, 4.5, s * x, F + 2.75, SIDE.to + 0.02);
    }
  }
  lay('rose', 9, 0, FOYER.ceil - 0.02, -10);
  lay('rose', 16, 0, HALL.ceil - 0.02, -33);
  hang('backdrop', 20, 8.6, 0, STAGE.y + 4.3, HALL.end + 0.05);
  return pieces;
}

export default async function navoiInside(k) {
  const { floor, wall } = surfaces(k);
  // What the floors rest on: from the ground to just under each of them.
  for (const [x0, x1, z0, z1] of [
    [-FOYER.half, FOYER.half, FOYER.back, FOYER.front],
    [-SIDE.out, -FOYER.half, SIDE.to, SIDE.from],
    [FOYER.half, SIDE.out, SIDE.to, SIDE.from],
    [-HALL.half, HALL.half, HALL.end, FOYER.back],
  ])
    k.box(x1 - x0, F - 0.012, z1 - z0, DADO, [(x0 + x1) / 2, 0, (z0 + z1) / 2]);
  foyer(k, floor, wall);
  sides(k, floor, wall);
  auditorium(k, floor, wall);
  const doc = k.document();
  const image = await sharp(Buffer.from(paintings())).png().toBuffer();
  textured(doc, 'paintings', image, painted());
  return doc;
}

export function place(spec) {
  const turn = THREE.MathUtils.degToRad(spec.heading);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const round = (n) => Math.round(n * 100) / 100 + 0;
  const world = (x, z) => [round(spec.at[0] + cos * x + sin * z), round(spec.at[1] - sin * x + cos * z)];
  const level = (y) => round(spec.ground + y);
  const decks = [];
  /** A floor from z0 at height y0 to z1 at height y1, x0 to x1 wide. */
  const deck = (x0, x1, z0, z1, y0 = F, y1 = y0) => {
    const corner = (x, z, y) => {
      const [wx, wz] = world(x, z);
      return [wx, level(y), wz];
    };
    const [a, b, c, d] = [corner(x0, z0, y0), corner(x1, z0, y0), corner(x1, z1, y1), corner(x0, z1, y1)];
    decks.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const walls = [];
  const block = (x0, x1, z0, z1, band = [F - 0.5, F + 2.5]) =>
    walls.push({
      y: band.map(level),
      outline: [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ].flatMap(([x, z]) => world(x, z)),
    });
  /** Blocks along x or z with the openings left free. */
  const fence = (from, to, openings, put) => {
    let start = from;
    for (const [middle, half] of [...openings].sort((a, b) => a[0] - b[0])) {
      put(start, middle - half);
      start = middle + half;
    }
    put(start, to);
  };

  // The steps from the square, the porch, the foyer, the side halls and the auditorium.
  deck(-STEPS.half, STEPS.half, STEPS.from, STEPS.to, F, STEPS.foot);
  deck(-STEPS.half, STEPS.half, FOYER.front, STEPS.from);
  deck(-FOYER.half, FOYER.half, FOYER.back, FOYER.front);
  for (const s of [-1, 1]) deck(...[s * FOYER.half, s * SIDE.out].sort((a, b) => a - b), SIDE.to, SIDE.from);
  deck(-HALL.half, HALL.half, STAGE.front, FOYER.back);

  // The portico's plinth is climbed by the steps only.
  const plinth = [-0.5, 1.2];
  for (const s of [-1, 1]) {
    block(...[s * STEPS.half, s * 19].sort((a, b) => a - b), STEPS.from - 0.2, STEPS.from, plinth);
    block(...[s * 18.8, s * 19].sort((a, b) => a - b), -4.5, STEPS.from, plinth);
  }
  fence(-FOYER.half, FOYER.half, [[0, DOOR.half]], (a, b) => block(a, b, FOYER.front, FOYER.front + 0.4));
  for (const s of [-1, 1]) {
    const x = s * FOYER.half;
    fence(FOYER.back, FOYER.front, ARCHES, (a, b) => block(...[x, x + s * 0.3].sort((p, q) => p - q), a, b));
    block(...[s * SIDE.out, s * (SIDE.out + 0.4)].sort((a, b) => a - b), SIDE.to, SIDE.from);
    const xs = [x, s * SIDE.out].sort((a, b) => a - b);
    block(...xs, SIDE.from, SIDE.from + 0.4);
    block(...xs, SIDE.to - 0.4, SIDE.to);
    block(...[s * HALL.half, s * (HALL.half + 0.4)].sort((a, b) => a - b), STAGE.front, FOYER.back);
  }
  fence(-HALL.half, HALL.half, DOORS, (a, b) => block(a, b, HALL.back, FOYER.back));
  for (const [x, z] of COLUMNS) block(x - 0.55, x + 0.55, z - 0.55, z + 0.55);
  for (const [x, z] of BENCHES) block(x - 0.5, x + 0.5, z - 1.53, z + 1.53);
  for (const [left, right] of BANKS) block(left, right, ROWS.at(-1) - 0.3, ROWS[0] + 0.4);
  // Nobody walks into the orchestra pit.
  block(-HALL.half, HALL.half, STAGE.front + 1.5, STAGE.front + 1.7);

  const [sx, sz] = world(0, 13);
  const [ix, iz] = world(0, 2);
  return {
    top: level(HALL.ceil + 1),
    doors: [
      {
        // Out on the square one faces away from the theatre, inside one faces into it.
        street: { x: sx, z: sz, yaw: round(turn) },
        inside: { x: ix, y: level(F), z: iz, yaw: round(Math.PI + turn) },
      },
    ],
    decks,
    walls,
  };
}
