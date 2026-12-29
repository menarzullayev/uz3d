// A varrak: the paper kite of the yards, square below and bowed above, on crossed reeds, with a long tail of paper bows.
// Faces +z, the middle of its sail at the origin. White where the city may dye it.
import * as THREE from 'three';

const PAPER = '#ffffff';
const REED = '#8a6a43';
const MARK = '#f2b92c';

const SAIL = [
  [-0.45, -0.5],
  [0.45, -0.5],
  [0.45, 0.34],
  [0.3, 0.5],
  [0, 0.57],
  [-0.3, 0.5],
  [-0.45, 0.34],
];

export default function varrak(k, level) {
  const far = level > 0;
  // Both faces of the paper.
  for (const turn of [0, Math.PI]) k.face(SAIL, PAPER, [0, 0, 0], [0, turn, 0]);
  const diamond = (r, x, y) => [
    [x - r, y],
    [x, y - r * 1.3],
    [x + r, y],
    [x, y + r * 1.3],
  ];
  for (const [turn, z] of [
    [0, 0.004],
    [Math.PI, -0.004],
  ])
    k.face(diamond(0.17, 0, 0.02), MARK, [0, 0, z], [0, turn, 0]);
  // The tail: a long one in the middle and two short ones at the corners.
  const tail = (x, top, bows, gap) => {
    for (let i = 1; i <= bows; i++) {
      const y = top - i * gap;
      const sway = 0.07 * Math.sin(i * 2);
      for (const turn of [0, Math.PI])
        k.face(diamond(0.055, 0, 0), i % 2 ? MARK : PAPER, [x + sway, y, 0], [0, turn, Math.PI / 2]);
    }
    if (!far) k.box(0.008, bows * gap, 0.008, REED, [x, top - bows * gap, 0]);
  };
  tail(0, -0.5, far ? 4 : 8, far ? 0.34 : 0.17);
  if (far) return;
  for (const x of [-0.45, 0.45]) tail(x, -0.5, 3, 0.15);
  // The reeds it is stretched on.
  for (const z of [0.008, -0.008]) {
    k.box(0.016, 1.06, 0.006, REED, [0, -0.5, z]);
    for (const a of [-1, 1]) k.add(new THREE.BoxGeometry(1.2, 0.014, 0.006), REED, [0, -0.08, z], [0, 0, a * 0.82]);
  }
}
