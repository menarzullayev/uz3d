// A carved wooden column of an ayvan: a marble foot, a shaft that swells and then tapers, carved all over from the
// ornament generator, and a capital of stepped wooden blocks. 4.2 m high.
import * as THREE from 'three';
import { ornament } from './ornament.mjs';
import { textured } from './station.mjs';

const WOOD = '#8a5a32';
const DARK = '#5b3b26';
const MARBLE = '#e6e0d0';
/** The shaft: [radius, height]. */
const SHAFT = [
  [0.12, 0.42],
  [0.2, 0.62],
  [0.19, 0.9],
  [0.14, 3.45],
  [0.18, 3.6],
];
const CAPITAL = [
  [0.44, 3.6],
  [0.66, 3.74],
  [0.92, 3.88],
];
/** How high the column is under its beam, and the beam's own height. */
export const SEAT = 4.02;
const SEAT_BEAM = 0.18;
/** The picture carved into the shaft. */
export const CARVING = { pattern: 'girih', palette: 'carved', tiling: 'octagon', cells: 2, angle: 60, strap: 0.07 };

/** The solid parts under the beam, the foot at [x, y, z], `s` times the size of an ayvan's column. */
export function column(k, level, [x, y, z] = [0, 0, 0], s = 1) {
  const sides = level ? 6 : 12;
  const turned = (profile, colour) =>
    k.turned(
      profile.map(([r, h]) => [r * s, h * s]),
      sides,
      colour,
      [x, y, z],
    );
  const box = (w, h, colour, up) => k.box(w * s, h * s, w * s, colour, [x, y + up * s, z]);
  box(0.62, 0.14, MARBLE, 0);
  turned(
    [
      [0.22, 0.14],
      [0.29, 0.22],
      [0.24, 0.34],
      [0.13, 0.42],
    ],
    MARBLE,
  );
  // Seen at a distance it is plain wood; near by, the carved skin lies 8 mm outside this core.
  turned(
    SHAFT.map(([r, h]) => [r - (level ? 0 : 0.008), h]),
    WOOD,
  );
  // Far away the three stepped blocks of the capital are one.
  if (level) box(0.66, 0.42, DARK, 3.6);
  else for (const [w, up] of CAPITAL) box(w, 0.14, DARK, up);
}

/** The carved skin of the shaft as textured pieces; `uv(u, h)` takes the turn 0..1 and the height on the column. */
export function carving(sides, [x, y, z], s, uv) {
  return SHAFT.slice(1).map(([r1, y1], i) => {
    const [r0, y0] = SHAFT[i];
    return {
      shape: new THREE.CylinderGeometry(r1 * s, r0 * s, (y1 - y0) * s, sides, 1, true).translate(
        x,
        y + ((y0 + y1) / 2) * s,
        z,
      ),
      uv: (u, v) => uv(u, y0 + v * (y1 - y0)),
    };
  });
}

export default async function ustun(k, level) {
  column(k, level);
  k.box(1.5, SEAT_BEAM, 0.3, WOOD, [0, SEAT, 0]);
  if (level) return;

  const { colour } = await ornament(CARVING);
  const doc = k.document();
  // Twice round the shaft; one picture is about as tall as it is wide, so the stars stay nearly square.
  textured(
    doc,
    'carving',
    colour,
    carving(12, [0, 0, 0], 1, (u, h) => [u * 2, -h / 0.55]),
  );
  return doc;
}
