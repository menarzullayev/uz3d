// Two courtyard gates for places people stop at, as wide as `prop-gate`. `style: 'wood'` is carved leaves between
// plaster posts under a small tiled roof; `'iron'` is painted leaves with a star pattern between brick posts. The
// patterns are drawn by the ornament generator and worn by the near level only.
import * as THREE from 'three';
import { ornament } from './ornament.mjs';
import { textured } from './station.mjs';

const STYLES = {
  wood: {
    post: ['#d8cdbb', '#a69a8a', '#8d8478'],
    leaf: '#6b4226',
    dark: '#4a2d1a',
    brass: '#c9a24a',
    picture: { pattern: 'islimi', palette: 'carved', cells: 2 },
  },
  iron: {
    post: ['#b9946a', '#8e7560', '#9b9085'],
    leaf: '#27566b',
    dark: '#1b3c4b',
    brass: '#d8c48a',
    picture: { pattern: 'girih', palette: 'iron', tiling: 'octagon', cells: 2, angle: 60, strap: 0.06 },
  },
};
const ROOF = '#9a5a40';
/** The middle of each leaf. */
const LEAVES = [-0.755, 0.755];
/** The patterned panels of a leaf: [width, bottom, top], and how many metres one picture takes. */
const PANELS = {
  wood: {
    metres: 0.67,
    at: [
      [1.2, 0.74, 2.08],
      [1.2, 0.14, 0.56],
    ],
  },
  iron: { metres: 0.6, at: [[1.2, 0.86, 2.06]] },
};

export default async function gates(k, level, spec) {
  const style = STYLES[spec.style];
  const [wall, foot, cap] = style.post;
  const wooden = spec.style === 'wood';
  for (const x of [-1.72, 1.72]) {
    k.box(0.42, 2.55, 0.42, wall, [x, 0, 0]);
    if (level) continue;
    k.box(0.48, 0.3, 0.48, foot, [x, 0, 0]);
    k.box(0.52, 0.1, 0.52, cap, [x, 2.55, 0]);
    if (!wooden) k.cylinder(0, 0.14, 0.24, 4, style.brass, [x, 2.65, 0]);
  }
  if (level) {
    k.box(3.02, wooden ? 2.52 : 2.3, 0.08, style.leaf);
    if (wooden) k.box(3.95, 0.14, 0.7, ROOF, [0, 2.52, 0]);
    return;
  }
  for (const x of LEAVES) {
    const side = Math.sign(x);
    if (wooden) {
      k.box(1.49, 2.2, 0.06, style.leaf, [x, 0.06, 0]);
      for (const [y, h] of [
        [0.06, 0.08],
        [0.6, 0.11],
        [2.14, 0.12],
      ])
        k.box(1.49, h, 0.03, style.dark, [x, y, 0.045]);
    } else {
      // The leaves rise towards the middle.
      const [left, right] = side < 0 ? [2.14, 2.42] : [2.42, 2.14];
      k.slab(
        [
          [-0.745, 0],
          [0.745, 0],
          [0.745, right],
          [0, 2.36],
          [-0.745, left],
        ],
        0.06,
        style.leaf,
        [x, 0.06, -0.03],
      );
      for (const [w, y, h] of [
        [1.3, 0.8, 0.06],
        [1.3, 2.06, 0.06],
        [1.3, 0.14, 0.05],
      ])
        k.box(w, h, 0.03, style.brass, [x, y, 0.045]);
      for (const dx of [-0.625, 0.625]) k.box(0.05, 1.32, 0.03, style.brass, [x + dx, 0.8, 0.045]);
      for (const dx of [-0.3, 0.3])
        k.slab(
          [
            [0, 0.26],
            [0.2, 0.48],
            [0, 0.7],
            [-0.2, 0.48],
          ],
          0.03,
          style.brass,
          [x + dx, 0, 0.03],
        );
    }
    k.box(0.07, 0.07, 0.05, style.brass, [side * 0.12, wooden ? 0.66 : 1, 0.085]);
  }
  k.box(0.07, wooden ? 2.2 : 2.36, 0.04, style.dark, [0, 0.06, 0.05]);
  if (wooden) {
    // The lintel fills up to the ridge; the rafters' ends lie just under the eaves.
    k.box(3.02, 0.48, 0.2, style.dark, [0, 2.26, 0]);
    for (let i = 0; i < 7; i++) k.box(0.1, 0.1, 0.62, style.dark, [-1.5 + i * 0.5, 2.52, 0]);
    k.box(3.95, 0.09, 0.42, ROOF, [0, 2.68, 0.17], [0.38, 0, 0]);
    k.box(3.95, 0.09, 0.42, ROOF, [0, 2.68, -0.17], [-0.38, 0, 0]);
  }

  const { colour } = await ornament(style.picture);
  const { metres, at } = PANELS[spec.style];
  const doc = k.document();
  const pieces = LEAVES.flatMap((x) =>
    at.flatMap(([w, low, high]) =>
      // The street side and the yard side, 8 mm clear of the leaf.
      [1, -1].map((face) => ({
        shape: new THREE.PlaneGeometry(w, high - low)
          .rotateY(face > 0 ? 0 : Math.PI)
          .translate(x, (low + high) / 2, face * 0.038),
        uv: (u, v) => [(u * w) / metres, -(v * (high - low)) / metres],
      })),
    ),
  );
  textured(doc, spec.style === 'wood' ? 'carving' : 'pattern', colour, pieces);
  return doc;
}
