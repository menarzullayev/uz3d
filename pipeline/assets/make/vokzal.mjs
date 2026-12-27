// Toshkent Shimoliy, the city's main railway station, as it looks today: a long pale stone building, its front of
// tall blue windows between columns, a great portal with a pointed arch in the middle, TOŞKENT on both halves of the
// roof and VOKZAL over the portal. Footprint from OpenStreetMap; `hall` is the line of the front, `square` the side
// the city is on.
import { arch, rect } from '../oriental.mjs';
import { sides } from '../plan.mjs';
import { block, facing, front, patch, sign } from './facade.mjs';
import { bench, bush, clock, door, lamp, rank, terrain } from './forecourt.mjs';

const STONE = '#ddd3bb';
const PALE = '#eee7d5';
const GLASS = '#1f4e7e';
const DEEP = '#163455';
const FRAME = '#8fa9bd';
const TILE = '#5f7f9b';
const SIGN = '#1d6fb8';
/** Heights of the wings, the middle and the portal; how deep the middle goes back. */
const [WING, MIDDLE, PORTAL, BACK] = [13, 19, 27, 32];

function portal(k, level, side, u, fine) {
  const { turn, at } = side;
  block(k, side, u, -1.5, 26, PORTAL + 1.5, 10, STONE, -6);
  patch(k, side, u, 0, 22, 25, TILE, 4.02);
  patch(k, side, u, 0, 19.6, 23.8, PALE, 4.04);
  k.face(arch(14.4, 12, 20.4, level ? 4 : 10), FRAME, at(u, 0, 4.06), turn);
  k.face(arch(11.6, 11.2, 18.2, level ? 4 : 10), DEEP, at(u, 0, 4.08), turn);
  patch(k, side, u, 21, 17, 2.4, FRAME, 4.06);
  for (const off of [-8.6, 8.6]) k.face(arch(2.4, 11, 14, level ? 3 : 6), GLASS, at(u + off, 2, 4.06), turn);
  if (!level) {
    for (const off of [-3.8, -1.3, 1.3, 3.8]) patch(k, side, u + off, 0, 0.16, 12.6, FRAME, 4.1);
    for (const y of [3.6, 7.2, 10.8]) patch(k, side, u, y, 11.6, 0.18, FRAME, 4.12);
    // The carved band above the arch.
    for (let i = 0; i < 12 && !fine; i++) patch(k, side, u - 7.7 + i * 1.4, 21.5, 0.8, 1.4, PALE, 4.08);
  }
  block(k, side, u, PORTAL, 27, 0.8, 10.8, PALE, -6.4);
  sign(k, side, u, PORTAL + 0.8, 'VOKZAL', 2.6, SIGN, 3, 0.3);
  if (level) return;
  k.cylinder(0.12, 0.16, 8, 5, '#b9bdc2', at(u, PORTAL + 0.8, -3));
  for (const [y, colour] of [
    [8, '#1eb53a'],
    [8.6, '#f4f4f4'],
    [9.2, '#0099b5'],
  ]) {
    const flag = at(u + 1.6, PORTAL + y - 1, -3);
    k.face(rect(3, 0.6), colour, flag, turn);
    k.face(rect(3, 0.6), colour, flag, [0, turn[1] + Math.PI, 0]);
  }
}

/** Six bays of tall windows between columns, from `u0` to `u1` along the front of the middle. */
function bays(k, level, side, u0, u1, fine) {
  const step = (u1 - u0) / 6;
  for (let i = 0; i < 6; i++) {
    const u = u0 + (i + 0.5) * step;
    patch(k, side, u, 1.2, 3.8, 12.4, GLASS, 0.02);
    if (level) continue;
    if (fine) {
      framed(k, side, u, 1.2, 3.8, 12.4, 2, [3.1, 6.2, 9.3]);
      for (const off of [-1.3, 1.3]) {
        patch(k, side, u + off, 15.4, 1.3, 1.9, GLASS, 0.02);
        framed(k, side, u + off, 15.4, 1.3, 1.9, 1, []);
      }
      continue;
    }
    for (const off of [-0.65, 0.65]) patch(k, side, u + off, 1.2, 0.09, 12.4, FRAME, 0.04);
    for (const y of [4.3, 7.4, 10.5]) patch(k, side, u, y, 3.8, 0.12, FRAME, 0.06);
    for (const off of [-1.3, 1.3]) patch(k, side, u + off, 15.4, 1.3, 1.9, GLASS, 0.02);
  }
  for (let i = 0; i <= 6; i++) {
    // Clear of the portal and of the building's corner.
    const u = Math.min(Math.max(u0 + i * step, u0 + 0.9), u1 - 0.9);
    if (fine) k.cylinder(0.48, 0.55, 13, 16, PALE, side.at(u, 0, 0.55));
    else block(k, side, u, 0, 1.1, 13, 1, PALE, 0);
    if (!level) {
      block(k, side, u, 13, 1.7, 0.7, 1.4, PALE, 0);
      block(k, side, u, 0, 1.5, 1.2, 1.3, STONE, 0);
    }
  }
  const [u, wide] = [(u0 + u1) / 2, u1 - u0];
  if (level) patch(k, side, u, 15.4, wide - 2, 1.9, TILE, 0.02);
  block(k, side, u, 13.7, wide, 0.9, 1.5, PALE, 0);
  block(k, side, u, MIDDLE - 0.3, wide + 0.6, 0.8, 0.9, PALE, 0);
  sign(k, side, u, MIDDLE + 0.5, 'TOŞKENT', 2.8, SIGN, 0.3);
}

/** A window's stone frame and its bars, standing out of the wall. */
function framed(k, side, u, y, wide, tall, uprights, rails) {
  for (const off of [-wide / 2, wide / 2]) block(k, side, u + off, y, 0.22, tall, 0.28, PALE, 0);
  block(k, side, u, y - 0.25, wide + 0.5, 0.25, 0.42, PALE, 0);
  block(k, side, u, y + tall, wide + 0.4, 0.3, 0.36, PALE, 0);
  for (let i = 1; i <= uprights; i++)
    block(k, side, u - wide / 2 + (i * wide) / (uprights + 1), y, 0.1, tall, 0.1, FRAME, 0.01);
  for (const up of rails) block(k, side, u, y + up, wide, 0.12, 0.13, FRAME, 0.01);
}

/** What a computer sees from the square: the steps and doors, the clock, the carving, and the square's furniture. */
function near(k, side, grade, middle) {
  const { turn, at, length } = side;
  const ground = terrain(side, grade);
  const floor = ground(middle, 8) + 0.6;
  for (let i = 0; i < 5; i++)
    block(k, side, middle, -1.5, 28 - i * 0.6, floor + 1.5 - i * 0.15, 1.2 + i * 0.5, '#c9c1ae', 4);
  door(k, side, middle, floor, 10.5, 3.8, 5, '#6b4a32', DEEP, 4.14);
  block(k, side, middle, floor + 4.15, 4.6, 1.1, 0.14, SIGN, 4.1);
  k.text('KIRIŞ', 0.75, PALE, at(middle, floor + 4.7, 4.26), turn);
  clock(k, side, middle, 22.3, 4.14, 1.5);
  // The carved band on both sides of the clock: diamonds of two colours in two rows.
  for (let i = 0; i < 20; i++) {
    const off = i < 10 ? -8 + i * 0.66 : 2.06 + (i - 10) * 0.66;
    for (const [row, colour] of [
      [21.35, i % 2 ? PALE : STONE],
      [22.35, i % 2 ? STONE : PALE],
    ])
      k.face(
        [
          [0, 0],
          [0.3, 0.45],
          [0, 0.9],
          [-0.3, 0.45],
        ],
        colour,
        at(middle + off, row, 4.09),
        turn,
      );
  }
  // None before the doors.
  for (let u = -8; u <= length + 8; u += 11) if (Math.abs(u - middle) > 10) lamp(k, side, u, 15, ground(u, 15), true);
  for (let u = 3; u < length - 2; u += 5.6) {
    if (Math.abs(u - middle) > 16) bush(k, side, u, 9, ground(u, 9));
  }
  for (const part of [0.08, 0.2, 0.32, 0.68, 0.8, 0.92]) bench(k, side, length * part, 17, ground(length * part, 17));
  for (const part of [0.14, 0.86]) rank(k, side, length * part, 21, ground(length * part, 21));
}

export default function vokzal(k, level, { outline, hall, square, grade, fine }) {
  const side = front(hall[0], hall[1], square);
  const middle = side.length / 2;
  k.prism(outline, -1.5, WING + 1.5, STONE);
  block(k, side, middle, -1.5, side.length, MIDDLE + 1.5, BACK, STONE, -BACK);
  if (level > 1) {
    block(k, side, middle, -1.5, 26, PORTAL + 1.5, 10, STONE, -6);
    k.face(arch(11.6, 11.2, 18.2, 2), DEEP, side.at(middle, 0, 4.08), side.turn);
    for (const u of [(middle - 13) / 2, side.length - (middle - 13) / 2])
      patch(k, side, u, 1.2, middle - 17, 12.4, GLASS, 0.02);
    return;
  }
  portal(k, level, side, middle, fine);
  bays(k, level, side, 0, middle - 13, fine);
  bays(k, level, side, middle + 13, side.length, fine);
  if (fine) near(k, side, grade, middle);

  // Windows along the wings and the side of the tracks.
  const inMiddle = ([x, z]) => {
    const [px, pz] = [x - side.from[0], z - side.from[1]];
    const u = px * side.along[0] + pz * side.along[1];
    const d = px * side.out[0] + pz * side.out[1];
    return u > -1 && u < side.length + 1 && d > -BACK - 1;
  };
  for (const wall of sides(outline)) {
    if (wall.length < 8 || inMiddle(wall.mid)) continue;
    const each = facing([wall.from[0], wall.from[1]], wall.out, wall.length);
    // The facade's own direction may run against ours.
    if (wall.along[0] * each.along[0] + wall.along[1] * each.along[1] < 0)
      each.at = (u, y, d = 0) => [
        wall.from[0] + wall.along[0] * u + wall.out[0] * d,
        y,
        wall.from[1] + wall.along[1] * u + wall.out[1] * d,
      ];
    const n = Math.floor(wall.length / 4.5);
    if (level) {
      patch(k, each, wall.length / 2, 3, wall.length - 2, 8, GLASS, 0.03);
    } else
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) * wall.length) / n;
        patch(k, each, u, 2, 2, 3.6, GLASS, 0.03);
        patch(k, each, u, 7.6, 2, 3.4, GLASS, 0.03);
      }
    block(k, each, wall.length / 2, WING - 0.2, wall.length, 0.6, 0.6, PALE, -0.1);
  }
}
