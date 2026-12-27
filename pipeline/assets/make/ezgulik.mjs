// The Ezgulik arch at the entrance of Independence Square: a long white colonnade that follows its line on the map,
// a raised gate in the middle and storks in flight above it. `line` in the spec is the line's [x, z] points.
import { stork } from '../figures.mjs';

const WHITE = '#efede6';
const SHADE = '#cfccc2';
const METAL = '#b9c2c9';
const STEP = '#a49d92';

export default function ezgulik(k, level, { line }) {
  // The line's length, and the point and turn at `t` metres along it.
  const parts = line.slice(1).map((to, i) => {
    const from = line[i];
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
    return { from, dx, dz, length: Math.hypot(dx, dz) };
  });
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const at = (t) => {
    let rest = t;
    let part = parts[0];
    for (part of parts) {
      if (rest <= part.length) break;
      rest -= part.length;
    }
    const k = rest / part.length;
    return { x: part.from[0] + part.dx * k, z: part.from[1] + part.dz * k, turn: Math.atan2(-part.dz, part.dx) };
  };
  /** A box `w` long across the colonnade's line at `t`. */
  const block = (t, w, h, d, colour, y) => {
    const p = at(t);
    k.box(w, h, d, colour, [p.x, y, p.z], [0, p.turn, 0]);
  };
  const middle = total / 2;
  const gate = 9; // half width of the raised gate
  const step = [7, 10, 20][level];
  const sides = [12, 6, 4][level];
  const columns = (from, to) => {
    const count = Math.max(1, Math.round((to - from) / step));
    for (let i = 0; i <= count; i++) {
      const p = at(from + ((to - from) * i) / count);
      k.cylinder(0.5, 0.65, 10, sides, WHITE, [p.x, 0, p.z]);
      if (level === 0) k.box(1.5, 0.45, 1.5, SHADE, [p.x, 9.55, p.z], [0, p.turn, 0]);
      if (level === 0) k.box(1.6, 0.5, 1.6, STEP, [p.x, 0, p.z], [0, p.turn, 0]);
    }
  };
  columns(0, middle - gate);
  columns(middle + gate, total);
  // The beam over the wings, in pieces short enough to follow the bend.
  const piece = [6, 12, 24][level];
  for (const [from, to] of [
    [0, middle - gate],
    [middle + gate, total],
  ]) {
    const count = Math.ceil((to - from) / piece);
    for (let i = 0; i < count; i++)
      block(from + ((to - from) * (i + 0.5)) / count, (to - from) / count + 0.15, 1.1, 1.8, WHITE, 10);
  }
  // The gate: two pairs of taller columns, a deep lintel and a pediment for the globe.
  const c = at(middle);
  // The lintel is straight while the line bends under it: its columns stand on its axis, not on the line.
  for (const t of [-gate, -gate + 1.8, gate - 1.8, gate])
    k.cylinder(0.65, 0.8, 13.5, sides, WHITE, [c.x + Math.cos(c.turn) * t, 0, c.z - Math.sin(c.turn) * t]);
  block(middle, gate * 2 + 2, 1.8, 2.6, WHITE, 13.5);
  block(middle, gate + 2, 1, 2.4, SHADE, 15.3);
  block(middle, 4, 1.2, 2, WHITE, 16.3);
  k.turned(
    [
      [0, 0],
      [1.1, 0.5],
      [1.45, 1.45],
      [1.1, 2.4],
      [0, 2.9],
    ],
    sides,
    METAL,
    [c.x, 17.5, c.z],
  );
  if (level > 1) {
    block(middle, 7, 1.6, 0.5, METAL, 20.4);
    return;
  }
  // Storks around and above the globe.
  const across = c.turn;
  for (const [along, up, size] of level
    ? [
        [-3, 21, 1.1],
        [3, 21.6, 1.1],
      ]
    : [
        [-4.2, 19.8, 0.9],
        [-2, 21.8, 1.1],
        [0.4, 23.2, 1.2],
        [2.6, 21.4, 1],
        [4.4, 19.6, 0.9],
      ]) {
    const x = c.x + Math.cos(across) * along;
    const z = c.z - Math.sin(across) * along;
    stork(k, [x, up, z], { turn: across, scale: size, sides: level ? 4 : 7, colour: METAL });
    k.tube(
      [
        [c.x, 20, c.z],
        [x, up, z],
      ],
      [0.08, 0.08],
      3,
      METAL,
    );
  }
}
