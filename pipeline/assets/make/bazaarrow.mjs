// A row of covered counters on a bazaar square, 6 m along x, made to stand end to end: a painted steel frame, a
// striped roof, a counter on each side and the aisle between them for the sellers. `goods` dresses it: 'fruit',
// 'spices', 'bread' or 'cloth'. A seller stands at [0, 0, 0.3] facing +z, or mirrored behind the other counter.
import * as THREE from 'three';

const STEEL = '#5f7f8f';
const WOOD = '#8b5a34';
const PLANK = '#b5793f';
const CARD = '#f4f1e8';
const INK = '#2b2b2b';
const SACK = '#c9b48a';
const CRUST = '#b0702c';

const DRESS = {
  fruit: {
    roof: ['#3f7a4f', '#f4f1e8'],
    colours: ['#c0392b', '#e07b1f', '#e0b13a', '#6a9a3a', '#6d3a6e'],
    price: '7000',
  },
  spices: {
    roof: ['#b8432f', '#efe3c6'],
    colours: ['#d9a21b', '#a9301d', '#7a5a2e', '#6e7f3a', '#9a6b3f', '#4a2a3a'],
    price: '5000',
  },
  bread: { roof: ['#8d979c', '#a9b2b6'], colours: ['#d9a04e', '#c98f4a'], price: '4000' },
  cloth: {
    roof: ['#2f6f9f', '#f4f1e8'],
    colours: ['#8c1c2b', '#e7b93c', '#2c6b4f', '#1f4f8c', '#5a2a6b', '#f2ead8'],
    price: '1000',
  },
};

/** The roof: eaves at z = ±1.8, the ridge along the middle. */
const [EAVE, RIDGE, OUT] = [2.36, 2.95, 1.8];
/** The counters' top. */
const TOP = 0.86;

/** A flat shape of three or four corners, seen from the side they run anticlockwise on. */
function face(k, [a, b, c, d], colour) {
  const corners = [a, b, c, ...(d ? [a, c, d] : [])];
  const shape = new THREE.BufferGeometry().setFromPoints(corners.map((p) => new THREE.Vector3(...p)));
  shape.computeVertexNormals();
  k.add(shape, colour);
}

/** The same, seen from both sides. */
function sheet(k, corners, colour) {
  face(k, corners, colour);
  face(k, [...corners].reverse(), colour);
}

function roof(k, stripes, count) {
  const w = 6 / count;
  for (const side of [-1, 1])
    for (let i = 0; i < count; i++) {
      const [x0, x1] = [-3 + i * w, -3 + (i + 1) * w];
      sheet(
        k,
        [
          [x0, EAVE, side * OUT],
          [x1, EAVE, side * OUT],
          [x1, RIDGE, 0],
          [x0, RIDGE, 0],
        ],
        stripes[i % 2],
      );
    }
}

/** What lies on one counter, whose middle is at `z`. */
const GOODS = {
  // Heaps in shallow crates.
  fruit(k, z, colours, side) {
    for (let i = 0; i < 4; i++) {
      const x = -2.1 + i * 1.4;
      const colour = colours[(i + (side > 0 ? 0 : 2)) % colours.length];
      k.box(1.2, 0.09, 0.56, PLANK, [x, TOP, z]);
      k.add(new THREE.CylinderGeometry(0.2, 0.44, 0.16, 5).scale(1, 1, 0.6), colour, [x, TOP + 0.17, z]);
      for (const [dx, dz] of [
        [-0.12, -0.05],
        [0.12, -0.04],
        [0, 0.08],
      ])
        k.add(new THREE.OctahedronGeometry(0.1), colour, [x + dx, TOP + 0.3 - Math.abs(dx) * 0.2, z + dz]);
    }
  },
  // Open sacks with a peak of spice or nuts in each.
  spices(k, z, colours, side) {
    for (let i = 0; i < 6; i++) {
      const x = -2.4 + i * 0.96;
      k.cylinder(0.24, 0.19, 0.26, 6, SACK, [x, TOP, z]);
      k.cylinder(0, 0.2, 0.2, 6, colours[(i + (side > 0 ? 0 : 3)) % colours.length], [x, TOP + 0.26, z]);
    }
  },
  // Stacks of flat loaves on a white cloth.
  bread(k, z, colours) {
    k.box(5.6, 0.012, 0.6, CARD, [0, TOP, z]);
    for (let i = 0; i < 4; i++) {
      const x = -2.1 + i * 1.4;
      for (let n = 0; n < 2; n++) k.cylinder(0.26, 0.28, 0.09, 6, colours[(i + n) % 2], [x, TOP + 0.012 + n * 0.09, z]);
      k.add(new THREE.CircleGeometry(0.13, 6).rotateX(-Math.PI / 2), CRUST, [x, TOP + 0.2, z]);
    }
  },
  // Bolts of silk, and lengths of it hung from the eaves.
  cloth(k, z, colours, side) {
    for (let i = 0; i < 7; i++)
      k.box(0.36, 0.13, 0.62, colours[(i + (side > 0 ? 0 : 2)) % colours.length], [-2.4 + i * 0.8, TOP, z]);
    for (let i = 0; i < 4; i++)
      k.box(0.36, 0.13, 0.62, colours[(i + 3) % colours.length], [-2.4 + i * 1.6, TOP + 0.13, z]);
    for (const [n, x] of [-2.3, -1.3, 1.3, 2.3].entries())
      for (let s = 0; s < 3; s++) {
        const [left, right, at] = [x - 0.3 + s * 0.2, x - 0.1 + s * 0.2, side * 1.5];
        const low = 1.55 + (n % 2) * 0.12;
        sheet(
          k,
          [
            [left, low, at],
            [right, low, at],
            [right, 2.4, at],
            [left, 2.4, at],
          ],
          colours[(n + (s % 2) * 2) % colours.length],
        );
      }
  },
};

export default function bazaarrow(k, level, spec) {
  const { roof: stripes, colours, price } = DRESS[spec.goods];
  if (level > 1) {
    // 40 triangles: the roof, a post at each end, and the counters' sides, ends and goods.
    roof(k, [stripes[0]], 1);
    for (const x of [-2.96, 2.96]) k.panel(0.1, RIDGE, STEEL, [x, 0, 0]);
    for (const side of [-1, 1]) {
      const [x, near, far] = [2.95, side * 1.41, side * 0.69];
      const [low, high] = [Math.min(near, far), Math.max(near, far)];
      const front = [
        [-x * side, 0, near],
        [x * side, 0, near],
        [x * side, TOP, near],
        [-x * side, TOP, near],
      ];
      face(k, front, WOOD);
      const back = [
        [x * side, 0, far],
        [-x * side, 0, far],
        [-x * side, TOP, far],
        [x * side, TOP, far],
      ];
      face(k, back, WOOD);
      const top = [
        [-x, TOP, high],
        [x, TOP, high],
        [x, TOP, low],
        [-x, TOP, low],
      ];
      face(k, top, colours[0]);
      for (const end of [-1, 1]) {
        const [from, to] = end > 0 ? [high, low] : [low, high];
        const corners = [
          [end * x, 0, from],
          [end * x, 0, to],
          [end * x, TOP, to],
          [end * x, TOP, from],
        ];
        face(k, corners, WOOD);
      }
    }
    return;
  }
  for (const x of [-2.96, 2.96]) for (const z of [-1.5, 1.5]) k.box(0.08, 2.42, 0.08, STEEL, [x, 0, z]);
  for (const z of [-1.5, 1.5]) k.box(6, 0.08, 0.08, STEEL, [0, 2.38, z]);
  for (const side of [-1, 1]) {
    k.box(5.7, TOP - 0.06, 0.6, WOOD, [0, 0, side * 1.05]);
    if (level) {
      // Far away the goods are three blocks of colour.
      for (let i = 0; i < 3; i++)
        k.box(1.5, 0.3, 0.55, colours[i % colours.length], [-1.9 + i * 1.9, 0.8, side * 1.05]);
      continue;
    }
    k.box(5.9, 0.06, 0.72, PLANK, [0, TOP - 0.06, side * 1.05]);
    GOODS[spec.goods](k, side * 1.02, colours, side);
    // The price card at the counter's edge.
    k.box(0.4, 0.2, 0.02, CARD, [-0.55, TOP, side * 1.4]);
    k.text(price, 0.11, INK, [-0.55, TOP + 0.1, side * 1.418], [0, side > 0 ? 0 : Math.PI, 0]);
  }
  if (level) {
    roof(k, stripes, 4);
    return;
  }
  for (const x of [-2.96, 2.96]) k.box(0.08, 0.08, 3, STEEL, [x, 2.38, 0]);
  k.box(6, 0.07, 0.07, STEEL, [0, RIDGE - 0.08, 0]);
  for (const x of [-2.96, 2.96]) k.box(0.07, 0.5, 0.07, STEEL, [x, 2.4, 0]);
  roof(k, stripes, 8);
  // The scalloped edge of the roof.
  for (const side of [-1, 1])
    for (let i = 0; i < 8; i++) {
      const x = -3 + i * 0.75;
      sheet(
        k,
        [
          [x, EAVE, side * OUT],
          [x + 0.75, EAVE, side * OUT],
          [x + 0.375, EAVE - 0.17, side * OUT],
        ],
        stripes[i % 2],
      );
    }
}
