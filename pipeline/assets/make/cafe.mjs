// A summer cafe set: a round table, four chairs and a parasol of eight wedges, two colours in turn.
import * as THREE from 'three';

const METAL = '#9aa0a6';
const SEAT = '#e9e2d0';
const DARK = '#4a3b30';
const WHITE = '#f4f1e8';
const CANVAS = { red: '#b8432f', blue: '#2f6f9f', green: '#3f7a4f' };

/** The parasol's wedges, each with its own underside so that those who sit see it. */
function parasol(k, sides, colour, under) {
  const [top, edge, radius] = [2.65, 2.2, 1.35];
  const rim = (i) => {
    const a = (i / sides) * Math.PI * 2;
    return new THREE.Vector3(radius * Math.sin(a), edge, radius * Math.cos(a));
  };
  const peak = new THREE.Vector3(0, top, 0);
  const wedge = (points) => {
    const shape = new THREE.BufferGeometry().setFromPoints(points);
    shape.computeVertexNormals();
    return shape;
  };
  for (let i = 0; i < sides; i++) {
    k.add(wedge([peak, rim(i), rim(i + 1)]), i % 2 ? WHITE : colour);
    k.add(wedge([peak, rim(i + 1), rim(i)]), under);
  }
}

function chair(k, level, turn) {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  // `u` to the side, `v` away from the table.
  const put = (u, y, v) => [sin * v + cos * u, y, cos * v - sin * u];
  const box = (w, h, d, colour, u, y, v) => k.box(w, h, d, colour, put(u, y, v), [0, turn, 0]);
  if (level) box(0.46, 0.46, 0.46, DARK, 0, 0, 0.85);
  else for (const u of [-0.2, 0.2]) for (const v of [0.65, 1.05]) box(0.04, 0.44, 0.04, METAL, u, 0, v);
  box(0.46, 0.05, 0.46, SEAT, 0, 0.44, 0.85);
  box(0.46, 0.45, 0.05, SEAT, 0, 0.49, 1.055);
}

export default function cafe(k, level, spec) {
  const colour = CANVAS[spec.canvas ?? 'red'];
  if (level > 1) {
    k.panel(0.06, 2.6, METAL);
    k.box(0.9, 0.04, 0.9, SEAT, [0, 0.72, 0]);
    parasol(k, 6, colour, colour);
    return;
  }
  k.cylinder(0.025, 0.025, 2.65, 6, METAL);
  k.cylinder(0.3, 0.34, 0.05, level ? 6 : 12, DARK);
  k.cylinder(0.45, 0.45, 0.04, level ? 8 : 16, SEAT, [0, 0.72, 0]);
  for (let i = 0; i < 4; i++) chair(k, level, (i * Math.PI) / 2);
  parasol(k, 8, colour, colour);
  if (level) return;
  for (const [x, z] of [
    [0.22, 0.1],
    [-0.18, 0.2],
    [-0.1, -0.24],
  ])
    k.cylinder(0.045, 0.035, 0.09, 8, WHITE, [x, 0.76, z]);
  k.turned(
    [
      [0, 0],
      [0.1, 0.06],
      [0.06, 0.15],
      [0, 0.17],
    ],
    8,
    colour,
    [0.18, 0.76, -0.14],
  );
}
