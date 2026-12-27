// A straight front to build on: `u` metres along it from the viewer's left, `d` in front of it, `y` up.
import { rect } from '../oriental.mjs';

/** The front from `a` to `b` ([x, z], in either order), facing the side `towards` lies on. */
export function front(a, b, towards) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const sign = (towards[0] - a[0]) * -dz + (towards[1] - a[1]) * dx > 0 ? 1 : -1;
  const out = [-dz * sign, dx * sign];
  const from = sign > 0 ? a : b;
  return facing(from, out, length);
}

/** The front that starts at `from`, on the viewer's left, and looks `out` of the wall. */
export function facing(from, out, length) {
  const along = [out[1], -out[0]];
  const turn = [0, Math.atan2(out[0], out[1]), 0];
  const at = (u, y, d = 0) => [from[0] + along[0] * u + out[0] * d, y, from[1] + along[1] * u + out[1] * d];
  return { from, along, out, length, turn, at };
}

/** A flat rectangle on a front: `wide` around `u`, from height `y` up by `tall`, `d` in front. */
export const patch = (k, side, u, y, wide, tall, colour, d) =>
  k.face(rect(wide, tall), colour, side.at(u, y, d), side.turn);

/** A block on a front, `d` to `d + deep` in front of it, from height `y`. */
export const block = (k, side, u, y, wide, tall, deep, colour, d) =>
  k.box(wide, tall, deep, colour, side.at(u, y, d + deep / 2), side.turn);

/** Letters standing on a roof at height `y`, on the low rail that carries them. */
export function sign(k, side, u, y, words, size, colour, d, rail = 0.5) {
  const wide = ((words.length * 5.6 - 1.6) * size) / 6;
  // A cedilla (Ş, Ç) hangs below the letters: the rail is tall enough for it, pale, and behind the letters.
  const foot = Math.max(rail, size / 4);
  block(k, side, u, y, wide, foot, 0.2, '#d9dcdf', d - 0.2);
  k.text(words, size, colour, side.at(u, y + foot + size / 2, d + 0.03), side.turn);
}
