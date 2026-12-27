// A tok ishkom, the vine arbour of the mahalla: a metal frame over the pavement, old trunks up two posts, leaves
// lying over the top and bunches of grapes hanging under them.
import * as THREE from 'three';

const METAL = '#5f7f8f';
const TRUNK = '#6b4a30';
const LEAF = ['#4f8a3a', '#66a044', '#3f7430'];
const GRAPE = ['#b9c85a', '#7b3f6b'];
const [WIDE, DEEP, HIGH] = [3, 2.4, 2.5];

/** A number in 0..1 that is the same for the same leaf. */
const at = (n) => Math.abs((Math.sin(n * 91.7) * 4375.85) % 1);

/** A vine leaf with so many corners, seen from above and from below. */
function leaf(k, corners, size, colour, position, turn, tilt) {
  const points = Array.from({ length: corners }, (_, i) => {
    const a = (i * Math.PI * 2) / corners;
    return [Math.cos(a) * size, Math.sin(a) * size * 0.9];
  });
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const up of [-1, 1]) {
    const flat = new THREE.ShapeGeometry(shape).rotateX((up * Math.PI) / 2);
    k.add(flat, colour, position, [tilt, turn, 0]);
  }
}

export default function vine(k, level) {
  for (const x of [-WIDE / 2, WIDE / 2])
    for (const z of [-DEEP / 2, DEEP / 2]) k.box(0.06, HIGH, 0.06, METAL, [x, 0, z]);
  for (const z of [-DEEP / 2, DEEP / 2]) k.box(WIDE + 0.06, 0.05, 0.05, METAL, [0, HIGH, z]);
  const rungs = level ? 2 : 6;
  for (let i = 0; i < rungs; i++)
    k.box(0.04, 0.04, DEEP, METAL, [-WIDE / 2 + (WIDE / (rungs - 1)) * i, HIGH + 0.05, 0]);
  for (const [x, lean] of [
    [-WIDE / 2 + 0.1, 0.12],
    [WIDE / 2 - 0.1, -0.1],
  ])
    k.tube(
      [
        [x, 0, -DEEP / 2 + 0.05],
        [x + lean, 0.9, -DEEP / 2 + 0.12],
        [x - lean * 0.5, 1.8, -DEEP / 2 + 0.05],
        [x, HIGH, -DEEP / 2 + 0.3],
      ],
      [0.07, 0.055, 0.045, 0.03],
      level ? 3 : 6,
      TRUNK,
    );
  // Far away fewer, larger and simpler leaves cover the same roof.
  const count = level ? 70 : 220;
  for (let i = 0; i < count; i++)
    leaf(
      k,
      level ? 3 : 5,
      level ? 0.42 : 0.19,
      LEAF[i % LEAF.length],
      [(at(i) - 0.5) * (WIDE + 0.2), HIGH + 0.1 + at(i + 200) * 0.14, (at(i + 500) - 0.5) * (DEEP + 0.2)],
      at(i + 900) * 6.28,
      (at(i + 40) - 0.5) * 0.4,
    );
  const bunches = level ? 4 : 11;
  for (let i = 0; i < bunches; i++)
    k.turned(
      [
        [0, 0],
        [0.075, 0.14],
        [0.05, 0.24],
        [0, 0.27],
      ],
      level ? 4 : 6,
      GRAPE[i % 2],
      [(at(i + 7) - 0.5) * (WIDE - 0.4), HIGH - 0.24, (at(i + 77) - 0.5) * (DEEP - 0.4)],
    );
}
