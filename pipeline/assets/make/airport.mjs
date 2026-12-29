// Toshkent International Airport's terminal for those flying out and in: low dark halls under white roofs, and
// before the doors a long glass front under a great flat canopy on thin columns, the airport's name on its edge.
// Footprints from OpenStreetMap; `hall` is the line of the departure front, `square` the side people come from.
import { sides } from '../plan.mjs';
import { block, facing, front, patch, sign } from './facade.mjs';

const WALL = '#8f877c';
const DARK = '#6c655c';
const WHITE = '#e8eaec';
const GLASS = '#2c4d68';
const FRAME = '#a9bccb';
const DOOR = '#bfe0f0';
const SIGN = '#1d4f9e';
/** The departure hall's and the arrival hall's heights; how far the glass front and the canopy stand out. */
const [OUT_HALL, IN_HALL, GLAZED, CANOPY] = [10, 8, 13.5, 28];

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

export default function airport(k, level, { outline, arrival, hall, square }) {
  const side = front(hall[0], hall[1], square);
  const { length, turn, at } = side;
  const middle = length / 2;

  k.prism(outline, -2, OUT_HALL + 2, WALL);
  k.prism(outline, OUT_HALL, 0.4, WHITE);
  k.prism(arrival, -2, IN_HALL + 2, WALL);
  k.prism(arrival, IN_HALL, 0.4, WHITE);
  // The glazed front, out past every step of the old wall, and the canopy over the forecourt.
  block(k, side, middle, -2, length, 11.5, GLAZED + 6, DARK, -6);
  patch(k, side, middle, 0.2, length - 6, 8.6, GLASS, GLAZED + 0.03);
  block(k, side, middle, 10.2, length + 8, 1.3, CANOPY + 8, WHITE, -8);
  // Its end nearest the road rises like a prow.
  k.slab(
    [
      [0, 10.2],
      [10, 11.9],
      [13, 13.6],
      [0, 11.5],
    ],
    CANOPY - GLAZED,
    WHITE,
    at(length + 4, 0, GLAZED),
    turn,
  );
  if (level > 1) return;

  for (let u = 4; u < length; u += level ? 28 : 14)
    k.cylinder(0.28, 0.34, 11.8, level ? 4 : 8, WHITE, at(u, -1.5, CANOPY - 2));
  // Blocks of darker stone break up the glass.
  for (const u of [length * 0.16, length * 0.5, length * 0.84]) block(k, side, u, 0, 7, 9.6, 1.4, DARK, GLAZED);
  for (const u of [length * 0.33, length * 0.67]) patch(k, side, u, 0, 9, 3.4, DOOR, GLAZED + 0.06);
  if (!level) {
    for (let u = 6; u < length - 4; u += 3) patch(k, side, u, 0.2, 0.12, 8.6, FRAME, GLAZED + 0.09);
    for (const y of [3.6, 6.2]) patch(k, side, middle, y, length - 6, 0.14, FRAME, GLAZED + 0.12);
    block(k, side, middle, 9.9, length + 8, 0.3, 0.3, DARK, CANOPY - 0.2);
  }
  // The name stands on the canopy's edge.
  sign(k, side, middle, 11.5, 'TOŞKENT XALQARO AEROPORTI', 2.6, SIGN, CANOPY - 0.5);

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
