// Toshkent International Airport's terminal for those flying out and in: low dark halls under white roofs, a long
// glass front, and over the drop-off road a great flat canopy on columns with the airport's name on its edge.
// Footprints from OpenStreetMap; `hall` is the line of the departure front, `square` the side people come from.
// The road runs along the front, 0 to 7 m out: nothing stands in it, the porches that reach over it stand on columns.
import { rect } from '../oriental.mjs';
import { sides } from '../plan.mjs';
import { block, facing, front, patch, sign } from './facade.mjs';
import { bench, bollard, bush, clock, door, lamp, post, rank, terrain } from './forecourt.mjs';

const WALL = '#8f877c';
const DARK = '#6c655c';
const WHITE = '#e8eaec';
const GLASS = '#2c4d68';
const FRAME = '#a9bccb';
const DOOR = '#bfe0f0';
const SIGN = '#1d4f9e';
const LIGHT = '#fff2c9';
/** The departure hall's and the arrival hall's heights; how far the columns, the name and the canopy stand out. */
const [OUT_HALL, IN_HALL, COLUMNS, NAME, CANOPY] = [10, 8, 14, 15.5, 16];

/** A facade of an outline as a front, `u` running along the outline. */
function wallOf(wall) {
  const side = facing(wall.from, wall.out, wall.length);
  side.at = (u, y, d = 0) => [
    wall.from[0] + wall.along[0] * u + wall.out[0] * d,
    y,
    wall.from[1] + wall.along[1] * u + wall.out[1] * d,
  ];
  return side;
}

/** A band of glass round a hall, between two heights. */
function band(k, level, outline, low, high, hidden) {
  for (const wall of sides(outline)) {
    if (wall.length < 10 || hidden(wall.mid)) continue;
    const side = wallOf(wall);
    patch(k, side, wall.length / 2, low, wall.length - 2, high - low, GLASS, 0.03);
    if (level) continue;
    for (let u = 5; u < wall.length - 2; u += 4) patch(k, side, u, low, 0.14, high - low, FRAME, 0.06);
  }
}

/** The front's own walls: the footprint without the porches that reach out over the road, and where those are. */
function porches(side, outline) {
  const where = ([x, z]) => {
    const [px, pz] = [x - side.from[0], z - side.from[1]];
    return [px * side.along[0] + pz * side.along[1], px * side.out[0] + pz * side.out[1]];
  };
  const out = (p) => {
    const [u, d] = where(p);
    return u > -2 && u < side.length + 2 && d > 0.6;
  };
  const start = outline.findIndex((p) => !out(p));
  const found = [];
  let run = [];
  for (let i = 1; i <= outline.length; i++) {
    const p = outline[(start + i) % outline.length];
    if (out(p)) run.push(where(p));
    else if (run.length) {
      const [us, ds] = [run.map((q) => q[0]), run.map((q) => q[1])];
      const [u0, u1] = [Math.min(...us), Math.max(...us)];
      found.push({ u: (u0 + u1) / 2, wide: u1 - u0, deep: Math.max(...ds) });
      run = [];
    }
  }
  return { walls: outline.filter((p) => !out(p)), found };
}

/** What a computer sees from the road: framed doors, the canopy's lamps, the rank, and the forecourt's furniture. */
function near(k, side, grade, found) {
  const { length, turn, at } = side;
  const ground = terrain(side, grade);
  for (const { u } of found) {
    door(k, side, u, ground(u, 0), 8, 3.4, 4, '#cfd4d8', DOOR, 0.05);
    k.text('KIRIŞ', 0.7, WHITE, at(u, ground(u, 0) + 4.2, 0.22), turn);
    block(k, side, u, ground(u, 0) + 3.75, 3.4, 0.9, 0.14, SIGN, 0.05);
  }
  for (let u = 3; u < length; u += 3) block(k, side, u, 0.2, 0.14, 8.6, 0.12, FRAME, 0.04);
  for (const y of [3.6, 6.2, 8.8]) block(k, side, length / 2, y, length - 6, 0.14, 0.16, FRAME, 0.04);
  // Lamps under the canopy, two rows of them.
  for (let u = -2; u < length + 2; u += 3.5)
    for (const d of [4, 11]) block(k, side, u, 10.12, 0.5, 0.08, 0.5, LIGHT, d);
  for (let u = 4; u < length; u += 14) {
    post(k, side, u, COLUMNS, 0, 0.35, 0.6, 12, DARK);
    block(k, side, u, 9.9, 1, 0.3, 1, FRAME, COLUMNS - 0.5);
  }
  for (let u = 2; u < length - 1; u += 2.5) bollard(k, side, u, 8, ground(u, 8));
  for (let u = 2; u < length + 6; u += 16) lamp(k, side, u, 19, ground(u, 19), false);
  // Clear of the porches and between two of the canopy's columns.
  rank(k, side, 25, 11, ground(25, 11));
  for (const part of [0.3, 0.42, 0.55, 0.72, 0.86]) bench(k, side, length * part, 11, ground(length * part, 11));
  for (const part of [0.25, 0.39, 0.46, 0.54, 0.64, 0.76, 0.8, 0.92])
    bush(k, side, length * part, 12.5, ground(length * part, 12.5));
  const u = length * 0.62;
  post(k, side, u, 10, ground(u, 10), 3.6, 0.12, 8, DARK);
  clock(k, side, u, ground(u, 10) + 4.4, 10, 0.85);
  for (const [n, colour] of ['#0099b5', '#1eb53a', '#0099b5'].entries()) {
    const pole = length - 4 - n * 3;
    post(k, side, pole, 19, ground(pole, 19), 8, 0.07, 8, FRAME);
    for (const [up, stripe] of [
      [7.4, colour],
      [6.9, WHITE],
      [6.4, '#1eb53a'],
    ])
      for (const round of [0, Math.PI])
        k.face(rect(1.8, 0.5), stripe, at(pole + 0.95, ground(pole, 19) + up, 19), [0, turn[1] + round, 0]);
  }
}

export default function airport(k, level, { outline, arrival, hall, square, grade, fine }) {
  const side = front(hall[0], hall[1], square);
  const { length, turn, at } = side;
  const middle = length / 2;
  const { walls, found } = porches(side, outline);

  k.prism(walls, -2, OUT_HALL + 2, WALL);
  k.prism(walls, OUT_HALL, 0.4, WHITE);
  k.prism(arrival, -2, IN_HALL + 2, WALL);
  k.prism(arrival, IN_HALL, 0.4, WHITE);
  // The glass front and the canopy over the road.
  patch(k, side, middle, 0.2, length - 6, 8.6, GLASS, 0.03);
  block(k, side, middle, 10.2, length + 8, 1.3, CANOPY + 8, WHITE, -8);
  // Its end nearest the road rises like a prow.
  k.slab(
    [
      [0, 10.2],
      [10, 11.9],
      [13, 13.6],
      [0, 11.5],
    ],
    CANOPY,
    WHITE,
    at(length + 4, 0, 0),
    turn,
  );
  // The porches: a roof over the road on two columns beyond it.
  for (const { u, wide, deep } of found) {
    block(k, side, u, 5.2, wide, 0.8, deep, DARK, 0);
    if (level > 1) continue;
    for (const off of [-0.4, 0.4]) post(k, side, u + off * wide, deep - 0.7, 0, 5.2, 0.3, level ? 4 : 8, DARK);
  }
  if (level > 1) return;

  for (let u = 4; u < length; u += level ? 28 : 14)
    post(k, side, u, COLUMNS, 0, 10.3, 0.32, level ? 4 : fine ? 12 : 8, WHITE);
  // Piers of darker stone break up the glass.
  for (const u of [length * 0.16, length * 0.6, length * 0.84]) block(k, side, u, 0, 5, 9.6, 0.4, DARK, 0.05);
  if (!fine) for (const u of [length * 0.33, length * 0.67]) patch(k, side, u, 0, 9, 3.4, DOOR, 0.09);
  if (!level && !fine) {
    for (let u = 6; u < length - 4; u += 3) patch(k, side, u, 0.2, 0.12, 8.6, FRAME, 0.12);
    for (const y of [3.6, 6.2]) patch(k, side, middle, y, length - 6, 0.14, FRAME, 0.15);
  }
  if (!level) block(k, side, middle, 9.9, length + 8, 0.3, 0.3, DARK, CANOPY - 0.2);
  // The name stands on the canopy's edge.
  sign(k, side, middle, 11.5, 'TOŞKENT XALQARO AEROPORTI', 2.6, SIGN, NAME);
  if (fine) near(k, side, grade, found);

  const covered = ([x, z]) => {
    const [px, pz] = [x - side.from[0], z - side.from[1]];
    const u = px * side.along[0] + pz * side.along[1];
    return u > -6 && u < length + 6 && px * side.out[0] + pz * side.out[1] > -8;
  };
  band(k, level, outline, 2.5, 7.5, covered);
  band(k, level, arrival, 1.2, 6, () => false);
  // The porch of the arrivals, on the walls that look the same way as the front.
  for (const wall of sides(arrival)) {
    if (wall.length < 15 || wall.out[0] * side.out[0] + wall.out[1] * side.out[1] < 0.7) continue;
    block(k, wallOf(wall), wall.length / 2, 6.4, wall.length, 0.6, 5, WHITE, 0);
  }
  // Cooling plant on the roofs.
  for (const [u, d] of [
    [20, -30],
    [48, -42],
    [86, -28],
    [104, -44],
  ])
    block(k, side, u, OUT_HALL + 0.4, 8, 2.2, 5, '#b9bdc2', d);
}
