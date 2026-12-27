// What the big map shows: a square of the city, moved and zoomed. North is up.
import type { Bounds } from './roads.ts';

export interface View {
  /** The middle, and the metres from edge to edge. */
  x: number;
  z: number;
  span: number;
}

/** The closest look, and what a city too large to read at once opens with, metres. */
const CLOSE = 400;
const AROUND = 4000;

const whole = (b: Bounds) => Math.max(b.maxX - b.minX, b.maxZ - b.minZ, CLOSE);
/** The view never leaves the city; along a side the whole city fits in, it stays in the middle. */
const hold = (at: number, span: number, min: number, max: number) =>
  span >= max - min ? (min + max) / 2 : Math.min(max - span / 2, Math.max(min + span / 2, at));
const within = ({ x, z, span }: View, b: Bounds): View => ({
  x: hold(x, span, b.minX, b.maxX),
  z: hold(z, span, b.minZ, b.maxZ),
  span,
});

/** A small city whole; a large one around the car. */
export const firstView = (b: Bounds, car: { x: number; z: number }): View =>
  within({ x: car.x, z: car.z, span: whole(b) > AROUND * 1.25 ? AROUND : whole(b) }, b);

/** `by` above one looks from farther. */
export const zoomed = (v: View, by: number, b: Bounds): View =>
  within({ ...v, span: Math.min(whole(b), Math.max(CLOSE, v.span * by)) }, b);

export const centred = (v: View, x: number, z: number, b: Bounds): View => within({ ...v, x, z }, b);
