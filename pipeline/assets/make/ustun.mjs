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

export default async function ustun(k, level) {
  const sides = level ? 6 : 12;
  k.box(0.62, 0.14, 0.62, MARBLE, [0, 0, 0]);
  k.turned(
    [
      [0.22, 0.14],
      [0.29, 0.22],
      [0.24, 0.34],
      [0.13, 0.42],
    ],
    sides,
    MARBLE,
  );
  // Seen at a distance it is plain wood; near by, the carved skin lies 8 mm outside this core.
  k.turned(
    SHAFT.map(([r, y]) => [r - (level ? 0 : 0.008), y]),
    sides,
    WOOD,
  );
  // Far away the three stepped blocks of the capital are one.
  if (level) k.box(0.66, 0.42, 0.66, DARK, [0, 3.6, 0]);
  else
    for (const [w, y] of [
      [0.44, 3.6],
      [0.66, 3.74],
      [0.92, 3.88],
    ])
      k.box(w, 0.14, w, DARK, [0, y, 0]);
  k.box(1.5, 0.18, 0.3, WOOD, [0, 4.02, 0]);
  if (level) return;

  const { colour } = await ornament({
    pattern: 'girih',
    palette: 'carved',
    tiling: 'octagon',
    cells: 2,
    angle: 60,
    strap: 0.07,
  });
  const skin = SHAFT.slice(1).map(([r1, y1], i) => {
    const [r0, y0] = SHAFT[i];
    return {
      shape: new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, true).translate(0, (y0 + y1) / 2, 0),
      // Twice round the shaft; one picture is about as tall as it is wide, so the stars stay nearly square.
      uv: (u, v) => [u * 2, -(y0 + v * (y1 - y0)) / 0.55],
    };
  });
  const doc = k.document();
  textured(doc, 'carving', colour, skin);
  return doc;
}
