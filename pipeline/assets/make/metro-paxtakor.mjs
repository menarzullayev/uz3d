// Paxtakor metro station (Chilonzor line, 1977), the cotton station: two rows of round columns faced with cream
// marble under flaring pierced capitals lit from inside, a long band of teal mosaic with cotton stars on both track
// walls, and a white ceiling crossed by beams with light between them.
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

const NAME = 'PAXTAKOR';
/** The bays between the column pairs, west to east: the middle x of each, all 6 m long. */
const BAYS = Array.from({ length: 16 }, (_, i) => WEST + 3 + 6 * i);
const CREAM = ['#dcc7a2', '#cfb58c', '#e4d3b2'];
const CAPITAL = { low: 3.72, high: 4.62, foot: 0.35, rim: 0.7 };
/** The walls' marble: closer tints than the columns', so that the courses only just show. */
const WARM = ['#d9c39c', '#d4bd95', '#ddc8a3'];
const MOSAIC = { low: 0.72, high: 2.92, wide: 5.4 };

function columns(k) {
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN]) {
      k.cylinder(0.4, 0.4, 0.14, 12, '#3b3b3d', [x, 0, z]);
      // Square marble tiles, course over course, no two courses alike.
      for (let i = 0; i < 8; i++) {
        const y = 0.14 + i * 0.45;
        k.turned(
          [
            [0.33, y],
            [0.33, Math.min(y + 0.45, CAPITAL.low)],
          ],
          12,
          CREAM[(i * 2) % CREAM.length],
          [x, 0, z],
          [0, i % 2 ? Math.PI / 12 : 0, 0],
        );
      }
      k.cylinder(0.38, 0.38, 0.06, 12, '#a98a52', [x, CAPITAL.low - 0.06, z]);
      k.cylinder(CAPITAL.rim + 0.03, CAPITAL.rim + 0.03, 0.07, 12, '#a98a52', [x, CAPITAL.high, z]);
      k.cylinder(0.3, 0.3, CEIL - CAPITAL.high - 0.07, 8, '#3f3426', [x, CAPITAL.high + 0.07, z]);
    }
}

/** Courses of warm marble behind the tracks, over a dark plinth; the mosaic lies on them. */
function marble(wall) {
  const [course, long, foot] = [0.73, 1.6, -0.35];
  for (const side of [-1, 1]) {
    const face = side > 0 ? '-z' : '+z';
    const z = side * WALL;
    wall(face, z, -HALF, HALF, RAIL, foot, '#4f453e');
    for (let row = 0; row < 7; row++) {
      const y = foot + row * course;
      const top = Math.min(CEIL, y + course);
      for (let i = 0, x = -HALF; x < HALF - 0.01; i++) {
        const next = Math.min(HALF, -HALF + long * (i + (row % 2 ? 0.5 : 1)));
        wall(face, z, x, next, y, top, WARM[(i * 5 + row * 3) % WARM.length]);
        x = next;
      }
    }
  }
}

/** The beams across the hall, one over every column pair and one between, and two along the column rows. */
function beams(k) {
  for (let x = WEST + 3; x < HALF; x += 3) k.box(0.55, 0.34, WALL * 2, '#e9e5da', [x, CEIL - 0.34, 0]);
  for (const z of [-COLUMN, COLUMN]) k.box(HALF - WEST, 0.2, 0.55, '#ded9cc', [(HALF + WEST) / 2, CEIL - 0.2, z]);
}

function hall(k) {
  const { floor, wall } = surfaces(k);
  platform(floor);
  // Dark granite diamonds with a light heart, one in every bay, and the yellow line one waits behind.
  for (const x of BAYS)
    for (const [r, colour, y] of [
      [1.7, '#4a4a4d', 0.02],
      [1.0, '#c9c6bd', 0.032],
      [0.45, '#4a4a4d', 0.044],
    ])
      k.add(new THREE.CircleGeometry(r, 4), colour, [x, y, 0], FACE.up);
  for (const side of [-1, 1]) {
    floor(-HALF, side * 4.4 - 0.07, HALF, side * 4.4 + 0.07, 0.016, '#d9b23a');
    track(k, floor, wall, side);
  }
  ends(wall);
  marble(wall);
  columns(k);
  beams(k);
  for (const side of [-1, 1])
    for (const x of [-24, 24])
      k.text(NAME, 0.45, '#3d2a20', [x, 3.35, side * (WALL - 0.02)], FACE[side > 0 ? '-z' : '+z']);
  stairHall(floor, wall);
  stairs(k);
  corridor(k, floor, wall, {
    name: NAME,
    posters: [
      ['PAXTA', '#1f5f9e', cotton],
      ['NAVRÖZ', '#2e7d5b', sun],
      ['METRO 1977', '#8c2f2f', train],
    ],
    // The third number: the ring lies a centimetre over its own (red) line, not out in the air.
    stands: [-1.1, -0.45, 0.055],
  });
}

/** An open cotton boll on its stalk. */
function cotton(k, at, turn) {
  const shape = (points, colour, layer) => k.face(points, colour, at(layer), turn);
  shape(
    [
      [-0.03, -0.5],
      [0.03, -0.5],
      [0.02, -0.1],
      [-0.02, -0.1],
    ],
    '#6b4a2b',
    0,
  );
  for (const [x, y] of [
    [-0.34, -0.14],
    [0.34, -0.14],
    [0, -0.28],
  ])
    shape(
      [
        [0, -0.1],
        [x, y],
        [x * 0.6, y + 0.22],
      ],
      '#7a5531',
      0,
    );
  for (const [i, [x, y]] of [
    [-0.17, 0.02],
    [0.17, 0.02],
    [0, 0.2],
    [0, -0.02],
  ].entries()) {
    const spot = at(1 + (i % 2));
    spot[1] += y;
    const along = Math.abs(Math.cos(turn[1])) > 0.5 ? 0 : 2;
    // On a wall that faces +x one reads towards -z, on -x towards +z.
    spot[along] += x * (along ? -Math.sin(turn[1]) : Math.cos(turn[1]));
    k.add(new THREE.CircleGeometry(0.17, 10), i === 3 ? '#e9e4d8' : '#fbf8ef', spot, turn);
  }
}

/** One picture for the painted parts: a mosaic panel, the pierced capital and plain light colours. */
const SHEET = { width: 1024, height: 640, panel: 417, capital: { y: 432, width: 512, height: 128 } };
/** The middle of each patch of plain colour, to the right of the capital. */
const PATCH = { light: [640, 500], ceiling: [760, 500] };

function paintings() {
  const { width, height, panel, capital } = SHEET;
  const poly = (points, fill, stroke = 'none', w = 0) =>
    `<path d="M${points.map((p) => p.join(' ')).join(' L')} Z" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const circle = (x, y, r, fill, stroke = 'none', w = 0) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const star = (x, y, outer, inner, turn = 0) =>
    Array.from({ length: 16 }, (_, i) => {
      const r = i % 2 ? inner : outer;
      const a = (i * Math.PI) / 8 + turn;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });
  const mid = panel / 2;

  // The mosaic: white scrolls on teal, three octagon stars, a cotton flower in the heart of each.
  const art = [`<rect width="${width}" height="${panel}" fill="#2c6b70"/>`];
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.5) * (width / 7);
    for (const y of [62, panel - 62]) art.push(circle(x, y, 44, 'none', '#bfe0d8', 9), circle(x, y, 16, '#e0b64c'));
  }
  for (const x of [170, 512, 854]) {
    art.push(
      circle(x, mid, 168, 'none', '#f4f0e2', 10),
      poly(star(x, mid, 162, 128), '#1f4f66', '#f4f0e2', 8),
      poly(star(x, mid, 112, 74, Math.PI / 8), '#e0b64c', '#f4f0e2', 5),
      circle(x, mid, 62, '#2c6b70', '#f4f0e2', 6),
    );
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      art.push(circle(x + 27 * Math.cos(a), mid + 27 * Math.sin(a), 24, '#fbf8ef'));
    }
    art.push(circle(x, mid, 14, '#8a6a3a'));
  }
  art.push(`<rect x="6" y="6" width="${width - 12}" height="${panel - 12}" fill="none" stroke="#e0b64c" stroke-width="12"/>
<rect x="20" y="20" width="${width - 40}" height="${panel - 40}" fill="none" stroke="#f4f0e2" stroke-width="6"/>`);

  // The capital: dark bronze cut through, the lamp's light in every hole.
  const cut = [`<rect width="${capital.width}" height="${capital.height}" fill="#3f3426"/>`];
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 25; i++) {
      const [x, y, r] = [(i + (row % 2) / 2) * (capital.width / 24), 30 + row * 34, 8 - row];
      cut.push(
        poly(
          [
            [x, y - r - 3],
            [x + r, y],
            [x, y + r + 3],
            [x - r, y],
          ],
          '#ffe2a0',
        ),
        circle(x + capital.width / 48, y + 17, 4, '#ffd27a'),
      );
    }
  cut.push(`<rect width="${capital.width}" height="10" fill="#b8964e"/>
<rect y="${capital.height - 10}" width="${capital.width}" height="10" fill="#b8964e"/>`);

  const patch = ([x, y], colour) => `<rect x="${x - 40}" y="${y - 40}" width="80" height="80" fill="${colour}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="${width}" height="${height}" fill="#e9e6dc"/>
<svg width="${width}" height="${panel}">${art.join('')}</svg>
<svg y="${capital.y}" width="${capital.width}" height="${capital.height}">${cut.join('')}</svg>
${patch(PATCH.light, '#fffbe6')}${patch(PATCH.ceiling, '#efece3')}
</svg>`;
}

/** The painted pieces, which the game leaves bright: the mosaic, the capitals, the ceiling and its lamps. */
function painted() {
  const { width, height, panel, capital } = SHEET;
  const flat =
    ([x, y]) =>
    () => [x / width, y / height];
  const pieces = [];
  const long = MOSAIC.high - MOSAIC.low;
  for (const side of [-1, 1])
    for (const x of BAYS)
      pieces.push({
        shape: new THREE.PlaneGeometry(MOSAIC.wide, long)
          .rotateY(side > 0 ? Math.PI : 0)
          .translate(x, MOSAIC.low + long / 2, side * (WALL - 0.012)),
        // A shape's own v runs upwards, the picture's downwards.
        uv: (u, v) => [u, ((1 - v) * panel) / height],
      });
  const tall = CAPITAL.high - CAPITAL.low;
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN])
      pieces.push({
        shape: new THREE.CylinderGeometry(CAPITAL.rim, CAPITAL.foot, tall, 12, 1, true).translate(
          x,
          CAPITAL.low + tall / 2,
          z,
        ),
        uv: (u, v) => [(u * capital.width) / width, (capital.y + (1 - v) * capital.height) / height],
      });
  const level = (w, d, x, y, z, patch) =>
    pieces.push({ shape: new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(x, y, z), uv: flat(patch) });
  level(HALF - WEST, WALL * 2, (HALF + WEST) / 2, CEIL, 0, PATCH.ceiling);
  // A lamp in every gap between two beams, over the platform and over each track.
  for (let x = WEST + 4.5; x < HALF; x += 3)
    for (const z of [-6.3, 0, 6.3]) level(1.2, z ? 2.6 : 4.4, x, CEIL - 0.012, z, PATCH.light);
  return pieces;
}

/** The blue and white band of the station's round pavilion, along both sides of the entrance. */
function band(k) {
  for (const side of [-1, 1]) {
    const turn = FACE[side > 0 ? '+x' : '-x'];
    k.add(new THREE.PlaneGeometry(7.2, 0.4), '#1f5c8f', [side * 2.412, 0.5, -3.7], turn);
    for (let z = -6.9; z < -0.4; z += 0.5)
      k.add(new THREE.CircleGeometry(0.15, 4), '#f4f2ea', [side * 2.424, 0.5, z], turn);
  }
}

export default async function metroPaxtakor(k, _level, spec) {
  if (spec.part === 'street') {
    street(k, NAME, '#d6c3a0', '#1f3f6e');
    band(k);
    return;
  }
  hall(k);
  const doc = k.document();
  const image = await sharp(Buffer.from(paintings())).png().toBuffer();
  textured(doc, 'paintings', image, painted());
  return doc;
}

export { place } from './station.mjs';
