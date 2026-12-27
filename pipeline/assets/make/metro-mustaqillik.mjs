// Mustaqillik maydoni metro station (Chilonzor line, 1977) as one finds it: two rows of white marble columns that
// open into faceted crowns like trees, a round white dome in every bay of the nave with a tall crystal chandelier
// Shafts are grey under white crowns, and the ribs are drawn dark enough to read from the platform.
// hung from it, a ceiling ribbed with stars around them and warm marble behind the tracks.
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

/** The bays between the column pairs, west to east: the middle x of each, all 6 m long. */
const BAYS = Array.from({ length: 16 }, (_, i) => WEST + 3 + 6 * i);
const DOME = { radius: 2.6, rise: 0.65, around: 20 };
const STONE = '#ecebe6';

/** The granite entrance says the name in Cyrillic inside; the signs above ground are Latin, as in the whole game. */
const NAME = 'MUSTAQILLIK MAYDONI';

function columns(k) {
  // The crown: three eight-sided tiers, each turned half a facet against the one below.
  const tiers = [
    [3.1, 0.3, 3.55, 0.58, 0],
    [3.55, 0.48, 4.2, 0.98, Math.PI / 8],
    [4.2, 0.82, CEIL, 1.45, 0],
  ];
  for (const x of COLUMNS)
    for (const z of [-COLUMN, COLUMN]) {
      k.box(0.66, 0.18, 0.66, '#8f8a86', [x, 0, z]);
      k.cylinder(0.27, 0.3, 2.92, 8, '#b4b5b3', [x, 0.18, z], [0, Math.PI / 8, 0]);
      for (const [y0, r0, y1, r1, turn] of tiers)
        k.turned(
          [
            [r0, y0],
            [r1, y1],
          ],
          8,
          turn ? '#bab8b1' : STONE,
          [x, 0, z],
          [0, turn, 0],
        );
    }
}

/** The walls behind the tracks: courses of warm marble over a dark granite plinth. */
function marble(wall) {
  const tints = ['#cdb59c', '#bea087', '#d6c2a8', '#b7937f'];
  const [course, long, foot] = [0.73, 1.6, -0.35];
  for (const side of [-1, 1]) {
    const face = side > 0 ? '-z' : '+z';
    const z = side * WALL;
    wall(face, z, -HALF, HALF, RAIL, foot, '#57484a');
    for (let row = 0; row < 7; row++) {
      const y = foot + row * course;
      const top = Math.min(CEIL, y + course);
      for (let i = 0, x = -HALF; x < HALF - 0.01; i++) {
        const next = Math.min(HALF, -HALF + long * (i + (row % 2 ? 0.5 : 1)));
        wall(face, z, x, next, y, top, tints[(i * 5 + row * 3) % tints.length]);
        x = next;
      }
    }
  }
}

function hall(k) {
  const { floor, wall } = surfaces(k);
  platform(floor);
  // Red granite under each dome, and the yellow line one waits behind.
  for (const x of BAYS)
    for (const [r, colour, y] of [
      [1.2, '#9a5d55', 0.016],
      [0.75, '#c7aa9c', 0.028],
    ])
      k.add(new THREE.CircleGeometry(r, 8, Math.PI / 8), colour, [x, y, 0], FACE.up);
  for (const side of [-1, 1]) {
    floor(-HALF, side * 4.4 - 0.07, HALF, side * 4.4 + 0.07, 0.016, '#d9b23a');
    track(k, floor, wall, side);
  }
  ends(wall);
  marble(wall);
  columns(k);
  for (const side of [-1, 1])
    for (const x of [-24, 24])
      k.text('МУСТАКИЛЛИК МАЙДОНИ', 0.4, '#3d2a20', [x, 2.9, side * (WALL - 0.02)], FACE[side > 0 ? '-z' : '+z']);
  stairHall(floor, wall);
  stairs(k);
  corridor(k, floor, wall, {
    name: NAME,
    posters: [
      ['MUSTAQILLIK', '#1f5f9e', stork],
      ['NAVRÖZ', '#2e7d5b', sun],
      ['METRO 1977', '#8c2f2f', train],
    ],
    stands: [-0.55, -0.05],
  });
}

/** The white stork of the arch on the square above, in flight. */
function stork(k, at, turn) {
  const shape = (points, colour, layer) => k.face(points, colour, at(layer), turn);
  shape(
    [
      [-0.04, 0],
      [-0.55, 0.3],
      [-0.3, 0.05],
      [-0.06, -0.08],
    ],
    '#f4f2ea',
    0,
  );
  shape(
    [
      [0.04, 0],
      [0.06, -0.08],
      [0.3, 0.05],
      [0.55, 0.3],
    ],
    '#f4f2ea',
    0,
  );
  shape(
    [
      [-0.55, 0.3],
      [-0.42, 0.14],
      [-0.3, 0.05],
    ],
    '#1d1d20',
    1,
  );
  shape(
    [
      [0.3, 0.05],
      [0.42, 0.14],
      [0.55, 0.3],
    ],
    '#1d1d20',
    1,
  );
  shape(
    [
      [-0.09, -0.02],
      [0, -0.2],
      [0.09, -0.02],
      [0, 0.1],
    ],
    '#f4f2ea',
    1,
  );
  shape(
    [
      [-0.03, 0.08],
      [0.03, 0.08],
      [0.07, 0.24],
      [0.02, 0.27],
    ],
    '#f4f2ea',
    1,
  );
  shape(
    [
      [0.05, 0.22],
      [0.22, 0.2],
      [0.05, 0.27],
    ],
    '#e8622c',
    2,
  );
  shape(
    [
      [-0.04, -0.18],
      [-0.02, -0.36],
      [0.02, -0.36],
      [0.04, -0.18],
    ],
    '#e8622c',
    0,
  );
}

/** One picture for all the painted parts: a dome, the ribbed ceiling of a bay, the side ceiling and plain colours. */
const SHEET = { width: 1024, height: 768, tile: 480, bay: 512, row: 496, side: 256 };
/** The middle of each patch of plain colour, in the lower right of the sheet. */
const PATCH = { light: [560, 640], glint: [680, 640], brass: [800, 640] };

function paintings() {
  const { tile: t, bay, row, side, width, height } = SHEET;
  const c = t / 2;
  const spot = (r, turn, mid = c) => [mid + r * Math.cos(turn), mid + r * Math.sin(turn)];
  const poly = (points, fill, stroke = 'none', w = 0) =>
    `<path d="M${points.map((p) => p.join(' ')).join(' L')} Z" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
  const star = (mid, n, outer, inner, turn = 0) =>
    Array.from({ length: n * 2 }, (_, i) => spot(i % 2 ? inner : outer, (i * Math.PI) / n + turn, mid));
  const ring = (r, stroke, w) =>
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}"/>`;

  // The dome: white, falling into soft shade at its rim, with the brass ring the chandelier hangs from.
  const dome = `<defs><radialGradient id="g"><stop offset="0" stop-color="#ffffff"/>
<stop offset="0.6" stop-color="#f6f5f0"/><stop offset="1" stop-color="#d3d1ca"/></radialGradient></defs>
<rect width="${t}" height="${t}" fill="url(#g)"/>${ring(c - 4, '#b5b2aa', 8)}${ring(c - 20, '#e4e2dc', 6)}
${ring(46, '#b8964e', 12)}${ring(28, '#d8bd7a', 6)}`;

  // Around it: plaster ribs, star inside star. The bay is 6 m along and 6.8 m across, the hole in it 5.2 m wide.
  const ribs = [`<rect width="${t}" height="${t}" fill="#d8d6cf"/>`];
  for (const [outer, inner, fill] of [
    [c * 1.4, c * 1.02, '#a5a29a'],
    [c * 1.18, c * 0.93, '#d4d2cb'],
    [c * 1.03, c * 0.86, '#908d85'],
  ])
    ribs.push(poly(star(c, 8, outer, inner, Math.PI / 8), fill, '#f4f3ee', 8));
  for (let i = 0; i < 4; i++) {
    const corner = spot(c * 1.2, Math.PI / 4 + (i * Math.PI) / 2);
    ribs.push(
      poly(
        star(0, 8, 34, 17).map(([x, y]) => [x + corner[0], y + corner[1]]),
        '#8f8c84',
        '#f4f3ee',
        4,
      ),
    );
  }

  // Over the tracks: a field of small eight-pointed coffers.
  const coffers = [`<rect width="${side}" height="${side}" fill="#cfccc4"/>`];
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const [x, y] = [(i + 0.5) * (side / 4), (j + 0.5) * (side / 4)];
      const points = star(0, 8, 30, 21).map(([u, v]) => [u + x, v + y]);
      coffers.push(poly(points, (i + j) % 2 ? '#d8d6cf' : '#98958d', '#f4f3ee', 3));
    }

  const patch = ([x, y], colour) => `<rect x="${x - 40}" y="${y - 40}" width="80" height="80" fill="${colour}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="${width}" height="${height}" fill="#d8d6cf"/>
<svg width="${t}" height="${t}">${dome}</svg>
<svg x="${bay}" width="${t}" height="${t}">${ribs.join('')}</svg>
<svg y="${row}" width="${side}" height="${side}">${coffers.join('')}</svg>
${patch(PATCH.light, '#fffbe6')}${patch(PATCH.glint, '#e9dfc0')}${patch(PATCH.brass, '#b08d48')}
</svg>`;
}

const flat =
  ([x, y]) =>
  () => [x / SHEET.width, y / SHEET.height];

/** The ceiling: a dome in every bay of the nave and the ribs around it, coffers over the tracks. */
function ceiling() {
  const { radius, rise, around } = DOME;
  const { width, height, tile, bay, row, side } = SHEET;
  const onTile = (x0, y0, size, u, v) => [(x0 + u * size) / width, (y0 + v * size) / height];
  const down = (shape, x, y, z) => shape.rotateX(Math.PI / 2).translate(x, y, z);
  const circle = Array.from({ length: around }, (_, i) => {
    const turn = (i / around) * Math.PI * 2;
    return new THREE.Vector2(radius * Math.cos(turn), radius * Math.sin(turn));
  });
  /** A level rectangle seen from below; `hole` leaves the round opening of the dome in its middle. */
  const panel = (x, z, long, wide, hole, uv) => {
    const [a, b] = [long / 2, wide / 2];
    const shape = new THREE.Shape([
      new THREE.Vector2(-a, -b),
      new THREE.Vector2(a, -b),
      new THREE.Vector2(a, b),
      new THREE.Vector2(-a, b),
    ]);
    if (hole) shape.holes.push(new THREE.Path(circle));
    // A shape's own uv are its x, y in metres.
    return {
      shape: down(new THREE.ShapeGeometry(shape), x, CEIL, z),
      uv: (u, v) => uv(u / long + 0.5, v / wide + 0.5),
    };
  };
  const pieces = [];
  for (const x of BAYS) {
    pieces.push(panel(x, 0, 6, COLUMN * 2, true, (u, v) => onTile(bay, 0, tile, u, v)));
    for (const s of [-1, 1])
      pieces.push(panel(x, (s * (COLUMN + WALL)) / 2, 6, WALL - COLUMN, false, (u, v) => onTile(0, row, side, u, v)));

    const cup = new THREE.RingGeometry(0.01, radius, around, 3);
    const p = cup.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -rise * (1 - (Math.hypot(p.getX(i), p.getY(i)) / radius) ** 2));
    cup.computeVertexNormals();
    pieces.push({ shape: down(cup, x, CEIL, 0), uv: (u, v) => onTile(0, 0, tile, u, v) });
    // The lip of the dome, a white ring that hides where the two meet.
    pieces.push({
      shape: down(new THREE.RingGeometry(radius - 0.03, radius + 0.16, around), x, CEIL - 0.012, 0),
      uv: flat(PATCH.light),
    });
  }
  return pieces;
}

/**
 * The chandeliers: from each dome three rings of crystal drops on a brass stem, one below the other, and a small
 * cluster over each track side. Textured, so that the game's shade leaves the crystal bright.
 */
function chandeliers() {
  const pieces = [];
  const box = (w, h, d, x, y, z, patch, turn = 0) =>
    pieces.push({ shape: new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(x, y, z), uv: flat(patch) });
  const ring = (radius, x, y, z) =>
    pieces.push({
      shape: new THREE.TorusGeometry(radius, 0.035, 3, 16).rotateX(Math.PI / 2).translate(x, y, z),
      uv: flat(PATCH.brass),
    });
  const drops = (n, radius, x, y, z, long, wide) => {
    for (let i = 0; i < n; i++) {
      const turn = (i / n) * Math.PI * 2;
      // Every other drop hangs lower, so that a tier sparkles and is not a drum.
      const drop = i % 2 ? 0.14 : 0;
      const [dx, dz] = [radius * Math.cos(turn), radius * Math.sin(turn)];
      box(wide, long, wide, x + dx, y - drop, z + dz, i % 2 ? PATCH.glint : PATCH.light, -turn);
    }
  };
  const apex = CEIL + DOME.rise;
  for (const x of BAYS) {
    box(0.06, apex - 3.3, 0.06, x, (apex + 3.3) / 2, 0, PATCH.brass);
    ring(0.62, x, 4.62, 0);
    ring(0.46, x, 4.1, 0);
    ring(0.28, x, 3.62, 0);
    for (let i = 0; i < 2; i++) box(1.24, 0.03, 0.03, x, 4.62, 0, PATCH.brass, (i * Math.PI) / 2);
    drops(10, 0.62, x, 4.36, 0, 0.46, 0.13);
    drops(8, 0.46, x, 3.88, 0, 0.4, 0.12);
    drops(6, 0.28, x, 3.44, 0, 0.34, 0.11);
    box(0.16, 0.3, 0.16, x, 3.2, 0, PATCH.light, Math.PI / 4);
    for (const s of [-1, 1]) {
      const z = (s * (COLUMN + WALL)) / 2;
      box(0.04, CEIL - 3.9, 0.04, x, (CEIL + 3.9) / 2, z, PATCH.brass);
      ring(0.2, x, 4.22, z);
      drops(5, 0.2, x, 4.02, z, 0.36, 0.09);
    }
  }
  return pieces;
}

export default async function metroMustaqillik(k, _level, spec) {
  // The entrance above ground is faced with red granite, the letters on it silver.
  if (spec.part === 'street') return street(k, NAME, '#8e5a52', '#eceaea');
  hall(k);
  const doc = k.document();
  const image = await sharp(Buffer.from(paintings())).png().toBuffer();
  textured(doc, 'paintings', image, [...ceiling(), ...chandeliers()]);
  return doc;
}

export { place } from './station.mjs';
