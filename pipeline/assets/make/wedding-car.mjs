// What makes a saloon a wedding car: rose satin ribbons with a golden thread in a V over the bonnet and the boot, a
// bunch of flowers at each end, two linked golden rings on the roof and a bow by every door handle. Laid on one car's own
// shape (`spec.car`) and in that car's frame: +z forward, the ground at 0, so it is drawn with the car's own place.
import * as THREE from 'three';

const SATIN = '#d6455f';
const GOLD = '#d8b04a';
const ROSE = '#c8283c';
const PINK = '#ee8aa0';
const WHITE = '#fdfaf4';
const LEAF = '#2f6b35';

/**
 * Measured on the drawn cars (cars/hero-high-*.glb): [z, height] along the middle of the bonnet and of the boot, from the
 * end of the car inwards, where the roof carries the rings, and half the width at the doors.
 */
export const CARS = {
  cobalt: {
    bonnet: [
      [2.2, 0.8],
      [2.0, 0.86],
      [1.8, 0.91],
      [1.6, 0.93],
      [1.4, 0.95],
      [1.2, 0.98],
      [1.05, 1.05],
    ],
    boot: [
      [-2.2, 1.07],
      [-1.8, 1.1],
      [-1.6, 1.11],
    ],
    roof: [-0.6, 1.43],
    side: 0.83,
  },
  gentra: {
    bonnet: [
      [2.2, 0.7],
      [2.0, 0.78],
      [1.8, 0.81],
      [1.6, 0.86],
      [1.4, 0.94],
      [1.2, 0.99],
      [1.0, 1.03],
    ],
    boot: [
      [-2.2, 0.88],
      [-2.0, 0.99],
      [-1.8, 1.02],
      [-1.6, 1.03],
    ],
    roof: [-0.3, 1.4],
    side: 0.83,
  },
  malibu: {
    bonnet: [
      [2.35, 0.83],
      [2.2, 0.88],
      [2.0, 0.92],
      [1.8, 0.96],
      [1.6, 0.99],
      [1.2, 1.03],
      [1.05, 1.12],
    ],
    boot: [
      [-2.35, 1.09],
      [-2.2, 1.11],
      [-2.0, 1.16],
      [-1.8, 1.18],
    ],
    roof: [-0.6, 1.48],
    side: 0.93,
  },
};

/** The height of a line of [z, y] points at `z`. */
export function height(line, z) {
  for (let i = 1; i < line.length; i++) {
    const [[za, ya], [zb, yb]] = [line[i - 1], line[i]];
    if ((z - zb) * (za - zb) >= 0) return ya + ((yb - ya) * (z - za)) / (zb - za);
  }
  return line.at(-1)[1];
}

/** A flat band lying on the metal from [x, z] to [x, z]; its sides are lower than its middle line. */
function ribbon(k, line, from, to, wide, lift, colour, pieces) {
  const at = [];
  const index = [];
  const side = new THREE.Vector3(to[1] - from[1], 0, from[0] - to[0]).setLength(wide / 2);
  for (let i = 0; i <= pieces; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / pieces;
    const z = from[1] + ((to[1] - from[1]) * i) / pieces;
    const y = height(line, z) + lift + 0.02 * (1 - Math.min(1, Math.abs(x) / 0.6));
    at.push(x + side.x, y, z + side.z, x - side.x, y, z - side.z);
    const a = i * 2;
    if (i < pieces) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry().setIndex(index);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.computeVertexNormals();
  k.add(geometry, colour);
}

/** A rose in the middle, roses round it and leaves showing from under them, all lying on `ground(z)`. */
function bunch(k, ground, [x, z], round, radius, far) {
  const rose = (r, colour, [rx, rz], over) =>
    k.add(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.75, 1), colour, [rx, ground(rz) + over, rz]);
  rose(radius * 0.7, ROSE, [x, z], radius * 0.6);
  const count = far ? 3 : round;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const at = [x + Math.sin(a) * radius, z + Math.cos(a) * radius];
    rose(radius * (far ? 0.75 : 0.55), [WHITE, PINK, ROSE][i % 3], at, radius * 0.35);
    if (far) continue;
    const b = a + Math.PI / count;
    const leaf = [
      [0, 0],
      [radius * 0.35, -radius * 0.45],
      [0, -radius * 1.1],
      [-radius * 0.35, -radius * 0.45],
    ];
    const [lx, lz] = [x + Math.sin(b) * radius * 0.9, z + Math.cos(b) * radius * 0.9];
    // Laid on the slope, its tip pointing away from the middle.
    const slope = Math.atan((ground(lz + 0.08) - ground(lz - 0.08)) / 0.16);
    k.face(leaf, LEAF, [lx, ground(lz) + 0.018, lz], [-Math.PI / 2 - slope, 0, b]);
  }
}

export default function weddingCar(k, level, { car }) {
  const shape = CARS[car];
  if (!shape) throw new Error(`no wedding car for "${car}"`);
  const far = level > 0;
  k.metal(GOLD, 0.3);
  const { bonnet, boot, side } = shape;
  const nose = bonnet[0][0] - 0.12;
  const screen = bonnet.at(-1)[0] + 0.05;
  const tail = boot[0][0] + 0.08;
  const glass = boot.at(-1)[0];
  for (const s of [-1, 1]) {
    for (const [line, from, to] of [
      [bonnet, [s * 0.07, nose], [s * 0.6, screen]],
      [boot, [s * 0.07, tail], [s * 0.55, glass]],
    ]) {
      ribbon(k, line, from, to, 0.11, 0.012, SATIN, far ? 4 : 10);
      if (!far) ribbon(k, line, from, to, 0.022, 0.018, GOLD, 10);
    }
  }
  bunch(k, (z) => height(bonnet, z), [0, nose - 0.14], 7, 0.15, far);
  bunch(k, (z) => height(boot, z), [0, tail + 0.12], 5, 0.11, far);

  // Two rings, each turned a little its own way so that they look linked.
  const [z, roof] = shape.roof;
  for (const s of [-1, 1]) {
    const ring = new THREE.TorusGeometry(0.15, 0.022, far ? 4 : 8, far ? 10 : 24).rotateY(s * 0.5);
    k.add(ring, GOLD, [s * 0.09, roof + 0.19, z]);
  }
  bunch(k, () => roof, [0, z], 6, 0.11, far);
  if (far) return;

  const loop = [
    [0, 0],
    [0.09, 0.055],
    [0.09, -0.045],
  ];
  const end = [
    [0, 0],
    [0.06, -0.12],
    [0.028, -0.14],
  ];
  for (const s of [-1, 1])
    for (const door of [-0.05, -0.95])
      for (const part of [loop, end])
        for (const mirror of [1, -1]) {
          // Turning a face over keeps it facing out only if its points go round the same way.
          const points = part.map(([x, y]) => [mirror * x, y]);
          if (mirror < 0) points.reverse();
          k.face(points, SATIN, [s * (side + 0.015), 0.96, door], [0, (s * Math.PI) / 2, 0]);
        }
}
