// Amir Temur xiyoboni metro station (Chilonzor line, 1977): square columns of white Nurata marble inlaid with red,
// each under a carved panel, track walls of reddish Gazgan marble with the name in metal letters, and a ceiling of
// stepped square coffers with carved plaster, one in every bay between white beams with light under them.
// Platform, stair, corridor and street entrance: station.mjs.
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

const NAME = 'AMIR TEMUR XIYOBONI';
/** The bays between the column pairs, west to east: the middle x of each, all 6 m long. */
const BAYS = Array.from({ length: 16 }, (_, i) => WEST + 3 + 6 * i);
const WHITE = '#eeeae2';
const RED = '#a9443a';
const PINK = ['#c99a85', '#bd8976', '#d5ac97', '#c4907c', '#d0a08a'];
const SHAFT = 0.3;
/** A coffer: the half sides of its steps, outer first, and how high each step goes. */
const STEPS = { half: [2.6, 1.95, 1.3], rise: 0.16 };
const BEAM = 0.26;

function columns(k) {
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN]) {
      k.box(SHAFT * 2 + 0.08, 0.2, SHAFT * 2 + 0.08, '#4a4340', [x, 0, z]);
      k.box(SHAFT * 2, CEIL - BEAM - 0.2, SHAFT * 2, WHITE, [x, 0.2, z]);
      // Two red strips up every face.
      for (const face of ['+x', '-x', '+z', '-z']) {
        const out = SHAFT + 0.012;
        const sign = face[0] === '+' ? 1 : -1;
        for (const side of [-0.13, 0.13]) {
          const at = face.endsWith('x') ? [x + sign * out, 1.83, z + side] : [x + side, 1.83, z + sign * out];
          k.add(new THREE.PlaneGeometry(0.07, 3.26), RED, at, FACE[face]);
        }
      }
    }
}

/** Great blocks of reddish marble behind the tracks, over a dark plinth. */
function marble(wall) {
  const [course, long, foot] = [0.75, 1.25, -0.35];
  for (const side of [-1, 1]) {
    const face = side > 0 ? '-z' : '+z';
    const z = side * WALL;
    wall(face, z, -HALF, HALF, RAIL, foot, '#5a4642');
    for (let row = 0; row < 7; row++) {
      const y = foot + row * course;
      const top = Math.min(CEIL, y + course);
      for (let i = 0, x = -HALF; x < HALF - 0.01; i++) {
        const next = Math.min(HALF, -HALF + long * (i + (row % 2 ? 0.5 : 1)));
        wall(face, z, x, next, y, top, PINK[(i * 3 + row * 2 + (i % 4)) % PINK.length]);
        x = next;
      }
    }
  }
}

function hall(k) {
  const { floor, wall } = surfaces(k);
  platform(floor);
  // A dark square with a lighter heart in every bay, and the yellow line one waits behind.
  for (const x of BAYS)
    for (const [half, colour, y] of [
      [1.5, '#4a4a4d', 0.02],
      [1.1, '#a9a7a2', 0.032],
      [0.35, '#4a4a4d', 0.044],
    ])
      floor(x - half, -half, x + half, half, y, colour);
  for (const side of [-1, 1]) {
    floor(-HALF, side * 4.4 - 0.07, HALF, side * 4.4 + 0.07, 0.016, '#d9b23a');
    track(k, floor, wall, side);
  }
  ends(wall);
  marble(wall);
  columns(k);
  for (const x of COLUMNS) k.box(0.6, BEAM, WALL * 2, WHITE, [x, CEIL - BEAM, 0]);
  for (const side of [-1, 1])
    for (const x of [-24, 24])
      k.text('АМИР ТЕМУР ХИЁБОНИ', 0.4, '#2e241f', [x, 3.0, side * (WALL - 0.02)], FACE[side > 0 ? '-z' : '+z']);
  stairHall(floor, wall);
  stairs(k);
  corridor(k, floor, wall, {
    name: NAME,
    posters: [
      ['AMIR TEMUR', '#1f5f9e', gumbaz],
      ['NAVRÖZ', '#2e7d5b', sun],
      ['METRO 1977', '#8c2f2f', train],
    ],
    // The third number: the ring lies a centimetre over its own (red) line, not out in the air.
    stands: [0, 0.05, 0.055],
  });
}

/** The ribbed turquoise dome of the Gur-e-Amir. */
function gumbaz(k, at, turn) {
  const shape = (points, colour, layer) => k.face(points, colour, at(layer), turn);
  const box = (x0, y0, x1, y1, colour, layer) =>
    shape(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      colour,
      layer,
    );
  box(-0.42, -0.48, 0.42, -0.3, '#d8b98a', 0);
  box(-0.27, -0.3, 0.27, -0.08, '#1d4f8a', 0);
  const dome = [
    [-0.27, -0.08],
    [-0.36, 0.08],
    [-0.3, 0.24],
    [-0.14, 0.36],
    [0, 0.46],
    [0.14, 0.36],
    [0.3, 0.24],
    [0.36, 0.08],
    [0.27, -0.08],
  ];
  shape(dome, '#2fb3b0', 0);
  for (const x of [-0.18, -0.06, 0.06, 0.18]) box(x - 0.012, -0.08, x + 0.012, 0.3 - Math.abs(x) * 0.4, '#177f86', 1);
}

/** One picture for the ceiling and the capitals: carved plaster, a coffer's side and plain light. */
const SHEET = {
  width: 1024,
  height: 768,
  medallion: { x: 0, y: 0, size: 512 },
  ledge: { x: 512, y: 0, width: 512, height: 64 },
  side: { x: 512, y: 96, width: 512, height: 48 },
  capital: { x: 512, y: 192, width: 192, height: 256 },
};
/** The middle of each patch of plain colour. */
const PATCH = { light: [760, 260], ceiling: [880, 260] };

function paintings() {
  const { width, height, medallion, ledge, side, capital } = SHEET;
  const poly = (points, fill, stroke = 'none', w = 0) =>
    `<path d="M${points.map((p) => p.join(' ')).join(' L')} Z" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const star = (x, y, outer, inner, turn = 0, n = 8) =>
    Array.from({ length: n * 2 }, (_, i) => {
      const r = i % 2 ? inner : outer;
      const a = (i * Math.PI) / n + turn;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });
  const within = (box, inner) =>
    `<svg x="${box.x}" y="${box.y}" width="${box.width ?? box.size}" height="${box.height ?? box.size}">${inner}</svg>`;

  // The carved plaster in the top of a coffer: star within star, all of one pale stone, the cuts in shadow.
  const c = medallion.size / 2;
  const carved = [
    `<rect width="${medallion.size}" height="${medallion.size}" fill="#ece4d0"/>`,
    `<rect x="10" y="10" width="${c * 2 - 20}" height="${c * 2 - 20}" fill="none" stroke="#b9a57e" stroke-width="12"/>`,
    poly(star(c, c, 238, 186, Math.PI / 8), '#dccfae', '#fbf6e8', 7),
    poly(star(c, c, 176, 130), '#c7b38a', '#fbf6e8', 7),
    poly(star(c, c, 122, 92, Math.PI / 8), '#e8dec4', '#a8916a', 6),
    poly(star(c, c, 74, 36), '#c7b38a', '#fbf6e8', 5),
    `<circle cx="${c}" cy="${c}" r="26" fill="#fff8e0"/>`,
  ];
  for (let i = 0; i < 4; i++) {
    const [x, y] = [i % 2 ? c * 2 - 74 : 74, i < 2 ? 74 : c * 2 - 74];
    carved.push(poly(star(x, y, 46, 24), '#d0bf97', '#fbf6e8', 4));
  }

  const rim = [`<rect width="${ledge.width}" height="${ledge.height}" fill="#efe9da"/>`];
  for (let x = 16; x < ledge.width; x += 32) rim.push(poly(star(x, 32, 14, 7), '#cbb98f'));
  rim.push(`<rect width="${ledge.width}" height="6" fill="#a9874a"/>`);
  const edge = `<rect width="${side.width}" height="${side.height}" fill="#c9bd9e"/>
<rect y="${side.height - 14}" width="${side.width}" height="14" fill="#a9874a"/>
<rect width="${side.width}" height="8" fill="#e8dfc6"/>`;

  // The panel over a column: white marble with red stone let into it.
  const { width: w, height: h } = capital;
  const panel = `<rect width="${w}" height="${h}" fill="#efeae0"/>
<rect x="14" y="14" width="${w - 28}" height="${h - 28}" fill="#a9443a"/>
${poly(star(w / 2, h / 2, 66, 40, Math.PI / 8), '#efeae0')}${poly(star(w / 2, h / 2, 34, 18), '#a9443a')}
<rect x="30" y="30" width="${w - 60}" height="26" fill="#efeae0"/>
<rect x="30" y="${h - 56}" width="${w - 60}" height="26" fill="#efeae0"/>`;

  const patch = ([x, y], colour) => `<rect x="${x - 40}" y="${y - 40}" width="80" height="80" fill="${colour}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="${width}" height="${height}" fill="#e4ded0"/>
${within(medallion, carved.join(''))}${within(ledge, rim.join(''))}${within(side, edge)}${within(capital, panel)}
${patch(PATCH.light, '#fffbe6')}${patch(PATCH.ceiling, '#ede8dc')}
</svg>`;
}

/** The painted pieces, which the game leaves bright: the ceiling with its coffers and lamps, the capitals. */
function painted() {
  const { width, height, medallion, ledge, side, capital } = SHEET;
  /** A piece's own 0..1 laid into a box of the sheet; a shape's v runs upwards, the picture's downwards. */
  const into = (box) => (u, v) => [
    (box.x + u * (box.width ?? box.size)) / width,
    (box.y + (1 - v) * (box.height ?? box.size)) / height,
  ];
  const flat =
    ([x, y]) =>
    () => [x / width, y / height];
  const pieces = [];
  const level = (w, d, x, y, z, uv) =>
    pieces.push({ shape: new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(x, y, z), uv });
  /** The square ring between two half sides, seen from below. */
  const ring = (x, outer, inner, y, uv) => {
    const band = outer - inner;
    for (const turn of [0, 1, 2, 3])
      pieces.push({
        shape: new THREE.PlaneGeometry(outer + inner, band)
          .translate(band / 2, inner + band / 2, 0)
          .rotateZ((turn * Math.PI) / 2)
          .rotateX(Math.PI / 2)
          .translate(x, y, 0),
        uv,
      });
  };
  const [outer] = STEPS.half;
  for (const x of BAYS) {
    // The flat ceiling of the nave round the coffer, and the plain ceiling over each track.
    for (const s of [-1, 1]) {
      level(6, COLUMN - outer, x, CEIL, (s * (COLUMN + outer)) / 2, flat(PATCH.ceiling));
      level(3 - outer, outer * 2, x + s * ((3 + outer) / 2), CEIL, 0, flat(PATCH.ceiling));
      level(6, WALL - COLUMN, x, CEIL, (s * (COLUMN + WALL)) / 2, flat(PATCH.ceiling));
      level(2.2, 2.2, x, CEIL - 0.012, s * 6.3, into(medallion));
    }
    STEPS.half.forEach((half, i) => {
      const low = CEIL + STEPS.rise * i;
      const high = low + STEPS.rise;
      // The step's four sides, facing inwards.
      for (let turn = 0; turn < 4; turn++)
        pieces.push({
          shape: new THREE.PlaneGeometry(half * 2, STEPS.rise)
            .translate(0, 0, -half)
            .rotateY((turn * Math.PI) / 2)
            .translate(x, (low + high) / 2, 0),
          uv: into(side),
        });
      const next = STEPS.half[i + 1];
      if (next) ring(x, half, next, high, into(ledge));
      else level(half * 2, half * 2, x, high, 0, into(medallion));
    });
  }
  // A lamp under every beam, across the nave and over the tracks.
  for (const x of COLUMNS)
    for (const [z, long] of [
      [0, COLUMN * 2 - 1.4],
      [-6.3, 3.6],
      [6.3, 3.6],
    ])
      level(0.24, long, x, CEIL - BEAM - 0.012, z, flat(PATCH.light));
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN])
      for (let turn = 0; turn < 4; turn++)
        pieces.push({
          shape: new THREE.PlaneGeometry(SHAFT * 2 - 0.06, 0.8)
            .translate(0, 0, SHAFT + 0.024)
            .rotateY((turn * Math.PI) / 2)
            .translate(x, 3.9, z),
          uv: into(capital),
        });
  return pieces;
}

export default async function metroAmirTemur(k, _level, spec) {
  // The entrance above ground is faced with red-brown granite, the letters on it gilded.
  if (spec.part === 'street') return street(k, NAME, '#8a5047', '#e0bc62');
  hall(k);
  const doc = k.document();
  const image = await sharp(Buffer.from(paintings())).png().toBuffer();
  textured(doc, 'paintings', image, painted());
  return doc;
}

export { place } from './station.mjs';
