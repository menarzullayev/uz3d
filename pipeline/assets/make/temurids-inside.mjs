// The hall of the Temurids museum: the great chandelier under the blue and gold dome, the band with Temur's motto,
// the gallery with its two stairs, the Quran stand, the cases and models. It stands inside the outer model
// (`temurids.mjs`), in the same frame. One set of numbers gives both the model and the walk data (`place`).
import * as THREE from 'three';
import { near, out, rotunda } from './rotunda.mjs';
import { arch } from './temurids.mjs';

const FLOOR = 3.5; // above the terrain under the building, which rises to 3.4 m over the model's base
// The inner face. The walking camera trails 4 m behind and must stay inside the outer model's wall (radius 27).
const WALL = 22;
const SIDES = 48;
const GALLERY = { inner: 16.5, y: FLOOR + 5 };
const CEIL = FLOOR + 9.6; // over the gallery
const DRUM = 13; // the round opening in that ceiling, up to the dome
const SPRING = CEIL + 3.4;
const APEX = SPRING + 10;
const STAIRS = [Math.PI / 2, (Math.PI * 3) / 2];
const STAIR = { from: 9, half: 1.6 };
const DOORS = [0]; // the portal towards the square
const HALL = { sides: SIDES, wall: WALL, floor: FLOOR, gallery: GALLERY, stair: STAIR, stairs: STAIRS, doors: DOORS };
const STAND = 1.5; // radius of the Quran stand
const CASES = [1, 3, 5, 7].map((i) => ({ a: (i * Math.PI) / 4, r: 6.5, long: 2.2, deep: 1.1 }));
const MODELS = [-1, 1].map((s) => ({ a: Math.PI + (s * Math.PI) / 7, r: 12, long: 2.6, deep: 2.6 }));
/** Cases along the gallery wall, every fourth segment. */
const UPPER = Array.from({ length: SIDES / 4 }, (_, i) => i * 4 + 2);

const MARBLE = '#e6e0d0';
const WALLS = '#e3d9c4';
const INLAY = '#3d5a6c';
const STONE = '#b9a98c';
const GOLD = '#d4a84a';
const BRONZE = '#96763a';
const BLUE = '#17264d';
const CREAM = '#efe6cf';
const WOOD = '#5b3b26';
const CRYSTAL = '#fff1c4';
const TURQUOISE = '#1f8fa3';
const PAINT = ['#7a3f2a', '#2f5f4a', '#9e3b35', '#c9821f', '#3a4f86'];

export default function temuridsInside(k) {
  const hall = rotunda(HALL);
  const { width, middle } = hall;
  const flat = (...args) => hall.flat(k, ...args);
  const panel = (...args) => hall.panel(k, ...args);
  /** A flat shape on a ring of radius `r`, facing the centre, its foot at height `y`. */
  const shape = (a, r, y, points, colour) => {
    const [x, z] = out(a, r);
    k.face(points, colour, [x, y, z], [0, a + Math.PI, 0]);
  };

  // The floor: marble with rings and an eight-pointed star.
  k.cylinder(WALL, WALL, FLOOR, SIDES, MARBLE);
  for (const [i, r] of [3.2, 8, 15.5, 20].entries()) flat(r, r + 0.5, FLOOR + 0.008, i % 2 ? STONE : INLAY);
  for (const [i, [side, colour]] of [
    [5.4, INLAY],
    [4.4, BRONZE],
  ].entries())
    for (const a of [0, Math.PI / 4])
      k.add(
        new THREE.PlaneGeometry(side, side).rotateX(-Math.PI / 2),
        colour,
        [0, FLOOR + 0.012 + i * 0.004, 0],
        [0, a, 0],
      );

  // The wall: marble dado, the doorway, arched niches with paintings below, smaller ones over the gallery.
  for (let i = 0; i < SIDES; i++) {
    const a = middle(i);
    panel(a, WALL, FLOOR, CEIL, width(WALL), WALLS);
    const door = near(a, DOORS, 0.2);
    panel(a, WALL - 0.015, FLOOR, FLOOR + 1.1, width(WALL), door ? '#e4f1f7' : STONE);
    if (door) panel(a, WALL - 0.02, FLOOR + 1.1, FLOOR + 3.4, width(WALL), '#e4f1f7');
    panel(a, WALL - 0.02, CEIL - 0.5, CEIL - 0.2, width(WALL), GOLD);
  }
  for (let i = 0; i < SIDES; i += 4) {
    const a = middle(i + 2);
    if (!near(a, [...DOORS, Math.PI], 0.45) && !near(a, STAIRS, 0.1)) {
      shape(a, WALL - 0.03, FLOOR + 1.1, arch(2.6, 3.1), GOLD);
      shape(a, WALL - 0.045, FLOOR + 1.25, arch(2.3, 2.8), BLUE);
      // A painting: sky, a robe, a head under a turban.
      const tone = PAINT[(i / 4) % PAINT.length];
      panel(a, WALL - 0.06, FLOOR + 1.35, FLOOR + 2.6, 1.5, tone);
      panel(a, WALL - 0.07, FLOOR + 2.6, FLOOR + 3, 0.45, '#d9a982');
      panel(a, WALL - 0.075, FLOOR + 2.95, FLOOR + 3.2, 0.62, CREAM);
    }
    shape(a, WALL - 0.03, GALLERY.y + 0.4, arch(2.2, 3.2), GOLD);
    shape(a, WALL - 0.045, GALLERY.y + 0.52, arch(1.9, 2.95), '#2c3f6e');
  }

  // The family tree of the Temurids, opposite the door.
  const north = Math.PI;
  shape(north, WALL - 0.2, FLOOR + 1.1, arch(8.4, 3.75), GOLD);
  shape(north, WALL - 0.215, FLOOR + 1.22, arch(8, 3.55), CREAM);
  const on = (side, y) => {
    const [x, z] = out(north, WALL - 0.25, side);
    return [x, y, z];
  };
  const branches = [
    [0, 1.3, 0, 3.3, 0.22],
    [0, 2.1, -2.6, 3.1, 0.12],
    [0, 2.1, 2.6, 3.1, 0.12],
    [0, 2.8, -1.4, 4, 0.09],
    [0, 2.8, 1.4, 4, 0.09],
  ];
  for (const [x0, y0, x1, y1, thick] of branches)
    k.tube([on(x0, FLOOR + y0), on(x1, FLOOR + y1)], [thick, thick * 0.6], 4, '#4f6b34');
  for (const [side, y] of [
    [0, 1.4],
    [0, 2.4],
    [0, 3.4],
    [-2.6, 3.1],
    [2.6, 3.1],
    [-1.4, 4],
    [1.4, 4],
    [-1.3, 2.6],
    [1.3, 2.6],
  ]) {
    const [x, at, z] = on(side, FLOOR + y);
    k.add(new THREE.CircleGeometry(0.3, 10), BRONZE, [x, at, z + 0.03], [0, north + Math.PI, 0]);
  }

  // The gallery on marble columns with gilded capitals, cases along its wall, and the stairs.
  hall.drawGallery(k, { floor: STONE, under: CREAM, edge: GOLD, rail: BRONZE, column: '#f4f1e8' }, 0.32);
  for (let i = 0; i < SIDES; i += 2) {
    const [x, z] = out(hall.column(i), GALLERY.inner + 0.45);
    k.cylinder(0.55, 0.34, 0.45, 8, GOLD, [x, GALLERY.y - 0.8, z]);
    k.cylinder(0.42, 0.5, 0.3, 8, STONE, [x, FLOOR, z]);
  }
  for (const i of UPPER) {
    const a = middle(i);
    const [x, z] = out(a, WALL - 1);
    k.box(2.2, 0.85, 0.8, WOOD, [x, GALLERY.y, z], [0, a, 0]);
    k.box(2.1, 0.4, 0.7, '#b9d6de', [x, GALLERY.y + 0.85, z], [0, a, 0]);
  }
  hall.drawStairs(k, ['#d8d1c0', '#c4bba6'], BRONZE, 22);

  // The ceiling over the gallery and its gilded edge.
  flat(DRUM, WALL, CEIL, CREAM, false);
  for (let i = 0; i < SIDES; i++) panel(middle(i), DRUM, CEIL, CEIL + 0.25, width(DRUM), GOLD);

  // The drum: the motto on a blue band, then two tiers of little arches under the dome.
  for (let i = 0; i < SIDES; i++) {
    const a = middle(i);
    panel(a, DRUM, CEIL + 0.25, CEIL + 1.7, width(DRUM), BLUE);
    panel(a, DRUM, CEIL + 1.7, SPRING, width(DRUM), BRONZE);
    shape(a, DRUM - 0.06, CEIL + 1.75, arch(1.35, 1), CREAM);
    shape(i * ((Math.PI * 2) / SIDES), DRUM - 0.12, CEIL + 2.55, arch(1.3, 0.95), GOLD);
  }
  const motto = 'KUCH ADOLATDADIR';
  for (const centre of [0, 1, 2, 3].map((i) => (i * Math.PI) / 2))
    for (const [i, letter] of [...motto].entries()) {
      if (letter === ' ') continue;
      const r = DRUM - 0.08;
      const a = centre - ((i - (motto.length - 1) / 2) * 0.7) / r;
      const [x, z] = out(a, r);
      k.text(letter, 0.75, CREAM, [x, CEIL + 0.98, z], [0, a + Math.PI, 0]);
    }

  // The dome: deep blue with gilded medallions.
  const rings = 7;
  const dome = (angle, j, inwards = 0) => {
    const phi = (j / rings) * (Math.PI / 2) * 0.93;
    const [x, z] = out(angle, (DRUM - inwards) * Math.cos(phi));
    return new THREE.Vector3(x, SPRING + (APEX - SPRING - inwards) * Math.sin(phi), z);
  };
  const mesh = (points, colour) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometry.computeVertexNormals();
    k.add(geometry, colour);
  };
  const skin = [];
  const gilt = [];
  const hearts = [];
  const step = (Math.PI * 2) / SIDES;
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < SIDES; i++) {
      const [a, b, c, d] = [
        dome(i * step, j),
        dome((i + 1) * step, j),
        dome((i + 1) * step, j + 1),
        dome(i * step, j + 1),
      ];
      // Wound to face the hall.
      skin.push(a, c, b, a, d, c);
      if (i % 2 !== j % 2 || j === rings - 1) continue;
      for (const [list, size, lift] of [
        [gilt, 0.95, 0.05],
        [hearts, 0.42, 0.09],
      ]) {
        const at = (di, dj) => dome((i + 0.5 + di * size) * step, j + 0.5 + dj * size * 0.5, lift);
        const [s, e, n, w] = [at(0, -1), at(1, 0), at(0, 1), at(-1, 0)];
        list.push(s, n, e, s, w, n);
      }
    }
  mesh(skin, BLUE);
  mesh(gilt, GOLD);
  mesh(hearts, '#35528f');
  const top = dome(0, rings);
  const eye = Math.hypot(top.x, top.z) + 0.1;
  flat(0, eye, top.y, GOLD, false);
  flat(0, eye * 0.55, top.y - 0.02, BLUE, false, 16);

  // The chandelier on its chain: a crystal bowl with gilded rings, fourteen lanterns around it.
  k.tube(
    [
      [0, top.y, 0],
      [0, FLOOR + 12.6, 0],
    ],
    [0.1, 0.1],
    4,
    BRONZE,
  );
  k.turned(
    [
      [0.01, 0],
      [0.3, 0.15],
      [0.2, 0.55],
      [1.3, 0.85],
      [2.5, 1.4],
      [3.2, 2.2],
      [3.25, 2.6],
      [2.6, 2.8],
      [1.1, 3.1],
      [0.6, 3.8],
      [0.01, 4.3],
    ],
    24,
    CRYSTAL,
    [0, FLOOR + 8.6, 0],
  );
  for (const [r, y] of [
    [3.27, 11.05],
    [2.5, 10],
    [1.3, 9.45],
  ])
    k.add(new THREE.TorusGeometry(r, 0.09, 4, 32), GOLD, [0, FLOOR + y, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const at = (r, y) => {
      const [x, z] = out(a, r);
      return [x, FLOOR + y, z];
    };
    k.tube([at(2.9, 11), at(3.9, 10.5), at(4.3, 11)], [0.07, 0.07, 0.07], 3, GOLD);
    k.turned(
      [
        [0.01, 0],
        [0.3, 0.1],
        [0.5, 0.55],
        [0.6, 1.1],
        [0.55, 1.25],
        [0.01, 1.3],
      ],
      8,
      CRYSTAL,
      at(4.3, 11),
    );
    k.cylinder(0.62, 0.62, 0.1, 8, GOLD, at(4.3, 12.1));
  }

  // The Quran on its stand under glass.
  k.cylinder(STAND, STAND + 0.1, 0.9, 8, '#2f5648', [0, FLOOR, 0]);
  k.cylinder(STAND + 0.08, STAND + 0.08, 0.08, 8, GOLD, [0, FLOOR + 0.9, 0]);
  for (const side of [-1, 1]) k.box(0.62, 0.09, 0.85, '#f3ead0', [side * 0.29, FLOOR + 1.08, 0], [0, 0, side * 0.22]);
  k.box(0.14, 0.14, 0.9, WOOD, [0, FLOOR + 0.96, 0]);
  for (const x of [-0.95, 0.95]) for (const z of [-0.7, 0.7]) k.box(0.05, 0.9, 0.05, GOLD, [x, FLOOR + 0.98, z]);
  for (const z of [-0.7, 0.7]) k.box(1.95, 0.05, 0.05, GOLD, [0, FLOOR + 1.86, z]);
  for (const x of [-0.95, 0.95]) k.box(0.05, 0.05, 1.4, GOLD, [x, FLOOR + 1.86, 0]);

  // Cases with their exhibits.
  for (const [n, { a, r, long, deep }] of CASES.entries()) {
    const [x, z] = out(a, r);
    k.box(long, 0.9, deep, WOOD, [x, FLOOR, z], [0, a, 0]);
    k.box(long - 0.1, 0.05, deep - 0.1, '#7a2f3a', [x, FLOOR + 0.9, z], [0, a, 0]);
    for (const side of [-0.65, 0, 0.65]) {
      const [gx, gz] = out(a, r, side);
      k.cylinder(0.08, 0.2, 0.25 + ((n + Math.round(side * 2) + 3) % 3) * 0.12, 8, GOLD, [gx, FLOOR + 0.95, gz]);
    }
    for (const end of [-long / 2 + 0.03, long / 2 - 0.03])
      for (const edge of [-deep / 2 + 0.03, deep / 2 - 0.03]) {
        const [px, pz] = out(a, r + edge, end);
        k.box(0.04, 0.65, 0.04, '#b9d6de', [px, FLOOR + 0.95, pz], [0, a, 0]);
      }
    k.box(long, 0.04, deep, '#b9d6de', [x, FLOOR + 1.6, z], [0, a, 0]);
  }

  // Two models of the great buildings: Gur-Emir with its ribbed dome, and the portal of Bibi-Khanym.
  for (const [n, { a, r, long }] of MODELS.entries()) {
    const [x, z] = out(a, r);
    k.box(long, 0.9, long, STONE, [x, FLOOR, z], [0, a, 0]);
    if (n === 0) {
      k.cylinder(0.85, 0.85, 0.7, 8, '#d9c79a', [x, FLOOR + 0.9, z]);
      k.cylinder(0.55, 0.55, 0.45, 12, '#2f5fae', [x, FLOOR + 1.6, z]);
      k.turned(
        [
          [0.58, 0],
          [0.7, 0.25],
          [0.6, 0.65],
          [0.32, 0.95],
          [0.01, 1.15],
        ],
        16,
        TURQUOISE,
        [x, FLOOR + 2.05, z],
      );
    } else {
      k.box(1.5, 1.5, 0.45, '#d9c79a', [x, FLOOR + 0.9, z], [0, a, 0]);
      shape(a, r - 0.235, FLOOR + 0.9, arch(0.8, 1.25), TURQUOISE);
      for (const side of [-0.92, 0.92]) {
        const [px, pz] = out(a, r, side);
        k.cylinder(0.12, 0.17, 1.9, 8, '#d9c79a', [px, FLOOR + 0.9, pz]);
        k.cylinder(0.01, 0.18, 0.3, 8, TURQUOISE, [px, FLOOR + 2.8, pz]);
      }
    }
  }
}

export function place(spec) {
  const door = { top: APEX + 3, street: 37.2, inside: WALL - 1, thick: 0.7 };
  return rotunda(HALL).walkData(spec, door, ({ block, post, bands }) => {
    const { middle } = rotunda(HALL);
    for (const { a, r, long, deep } of [...CASES, ...MODELS]) block(bands.ground, a, r, long, deep);
    for (const i of UPPER) block(bands.upper, middle(i), WALL - 1, 2.2, 0.8);
    post(bands.ground, STAND + 0.1);
  });
}
