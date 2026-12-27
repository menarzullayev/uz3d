// TsUM, the Tashkent department store (1964), as it looks today: a pale stone box, a front of blue mirrored glass in
// a stone frame with TOSHKENT UNIVERMAGI in big white letters, a recessed dark ground floor under a canopy, and a
// turquoise crest along the whole roof edge. Footprint from OpenStreetMap; the first facade is the glass front.
// The inside is `tsum-inside.mjs`.
import { rect } from '../oriental.mjs';
import { facades } from '../plan.mjs';

const HIGH = 16;
const STONE = '#d8d0c2';
const JOINT = '#bdb4a5';
const PANES = ['#1c5ea6', '#2470bd', '#18518f', '#3a86cc', '#1f66b0'];
const MULLION = '#9cbbda';
const CREST = '#2f9e9a';
const SHOP = '#33475a';
/** The glass of the front, between these heights, stone piers left at both ends. */
const GLASS = { low: 4.8, high: 13, pier: 1.6 };

/** Points and turn of a facade: `u` metres along it from its first corner, `d` in front of it. */
const on = ({ from, along, out }) => ({
  at: (u, y, d = 0) => [from[0] + along[0] * u + out[0] * d, y, from[1] + along[1] * u + out[1] * d],
  turn: [0, Math.atan2(out[0], out[1]), 0],
});

/** A flat rectangle on a facade: `wide` around `u`, from height `y` up by `tall`. */
const patch = (k, side, u, y, wide, tall, colour, d) => {
  const { at, turn } = on(side);
  k.face(rect(wide, tall), colour, at(u, y, d), turn);
};

function crest(k, level, side) {
  const { at, turn } = on(side);
  const step = level ? 3 : 1.25;
  const n = Math.max(1, Math.floor(side.length / step));
  const wide = side.length / n;
  for (let i = 0; i < n; i++)
    k.face(
      level
        ? [
            [-wide * 0.4, 0],
            [wide * 0.4, 0],
            [0, 0.7],
          ]
        : [
            [-wide * 0.42, 0],
            [wide * 0.42, 0],
            [wide * 0.3, 0.28],
            [wide * 0.08, 0.4],
            [0, 0.72],
            [-wide * 0.08, 0.4],
            [-wide * 0.3, 0.28],
          ],
      CREST,
      at((i + 0.5) * wide, HIGH + 0.18, 0.01),
      turn,
    );
  // The rail the teeth stand on.
  patch(k, side, side.length / 2, HIGH - 0.05, side.length, 0.25, CREST, 0.02);
}

function front(k, level, side) {
  const { at, turn } = on(side);
  const { length } = side;
  const wide = length - GLASS.pier * 2;
  const columns = level ? 12 : 36;
  const rows = level ? 2 : 5;
  const [w, h] = [wide / columns, (GLASS.high - GLASS.low) / rows];
  for (let i = 0; i < columns; i++)
    for (let j = 0; j < rows; j++)
      patch(k, side, GLASS.pier + (i + 0.5) * w, GLASS.low + j * h, w, h, PANES[(i * 7 + j * 3 + i * j) % 5], 0.012);
  if (!level) {
    for (let i = 0; i <= columns; i++)
      patch(k, side, GLASS.pier + i * w, GLASS.low, 0.07, GLASS.high - GLASS.low, MULLION, 0.024);
    for (let j = 0; j <= rows; j++) patch(k, side, length / 2, GLASS.low + j * h - 0.04, wide, 0.08, MULLION, 0.036);
  }
  // The ground floor: dark glass, set back behind its columns, and the canopy over them.
  patch(k, side, length / 2, 0, length - 0.8, 4, SHOP, 0.012);
  const posts = 10;
  if (!level) {
    for (let u = 1.9; u < length - 1; u += 1.4) patch(k, side, u, 0, 0.05, 4, '#8fa3b5', 0.024);
    patch(k, side, length / 2, 2.95, length - 0.8, 0.07, '#8fa3b5', 0.036);
    for (let i = 0; i <= posts; i++) {
      const u = 0.5 + (i * (length - 1)) / posts;
      // None in front of the doors in the middle.
      if (Math.abs(u - length / 2) > 3) k.box(0.45, 5.5, 0.55, STONE, at(u, -1.5, 0.28), turn);
    }
  }
  k.box(length, 0.6, 1.3, '#e6e0d4', at(length / 2, 4, 0.65), turn);
  // The doors in the middle, lit from inside.
  patch(k, side, length / 2, 0, 4.4, 3, '#a9c6d8', 0.048);
  if (!level) for (const u of [-2.2, -0.02, 2.2]) patch(k, side, length / 2 + u, 0, 0.14, 3, '#e8e4da', 0.06);
  // The name, white with a shadow so that it reads on the pale stone. The viewer's left is the facade's far end.
  for (const [words, u] of [
    ['TOSHKENT', length - 17],
    ['UNIVERMAGI', 17],
  ]) {
    if (!level) k.text(words, 1.45, '#6f675a', at(u - 0.09, 14.52, 0.012), turn);
    k.text(words, 1.45, '#fbfaf5', at(u, 14.6, 0.024), turn);
  }
  k.text('TU', 1.6, '#1f8a5b', at(length - 3.6, 14.6, 0.024), turn);
}

/** The blank walls: the joints of the stone slabs. */
function slabs(k, side) {
  for (let u = 3; u < side.length - 1; u += 3) patch(k, side, u, 0, 0.05, HIGH - 0.4, JOINT, 0.012);
  for (const y of [4, 8, 12]) patch(k, side, side.length / 2, y, side.length, 0.06, JOINT, 0.024);
}

export default function tsum(k, level, { outline }) {
  k.prism(outline, -1.5, HIGH + 1.5, STONE);
  const sides = facades(outline);
  if (level === 2) {
    patch(k, sides[0], sides[0].length / 2, GLASS.low, sides[0].length - 3, GLASS.high - GLASS.low, PANES[1], 0.02);
    for (const side of sides) patch(k, side, side.length / 2, HIGH - 0.3, side.length, 0.6, CREST, 0.02);
    return;
  }
  front(k, level, sides[0]);
  for (const side of sides) {
    crest(k, level, side);
    if (!level && side !== sides[0] && side.length > 8) slabs(k, side);
  }
  // Plant rooms and masts on the roof.
  for (const [x, z] of [
    [5.6, -12.9],
    [4.5, -9],
  ])
    k.box(3.2, 1.8, 3.2, '#b9b2a6', [x, HIGH, z]);
  for (const [x, z, tall] of [
    [5.6, -12.9, 8],
    [-8, -30, 5],
  ]) {
    k.cylinder(0.08, 0.14, tall + (x > 0 ? 0 : 1.8), 5, '#8d9095', [x, x > 0 ? HIGH + 1.8 : HIGH, z]);
    if (!level)
      for (const y of [0.55, 0.75, 0.92]) k.box(0.9, 0.1, 0.1, '#c9ccd0', [x, HIGH + (x > 0 ? 1.8 : 0) + tall * y, z]);
  }
}
