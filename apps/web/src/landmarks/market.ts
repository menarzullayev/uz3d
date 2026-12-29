// The open market round Chorsu: stalls under coloured umbrellas, rows with roofs, carts, crates and flower beds.
// The small things are made here from vertex colours; rows, stands and beds are the props and plants we have.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A part in one colour, ready to be merged with others. */
export function paint(g: THREE.BufferGeometry, hex: string) {
  const flat = g.index ? g.toNonIndexed() : g;
  const colour = new THREE.Color(hex);
  const count = flat.getAttribute('position').count;
  flat.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(Array.from({ length: count }, () => colour.toArray()).flat(), 3),
  );
  flat.deleteAttribute('uv');
  return flat;
}

export function merged(parts: THREE.BufferGeometry[]) {
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

const box = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number) =>
  paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const ball = (r: number, hex: string, x: number, y: number, z: number) =>
  paint(new THREE.IcosahedronGeometry(r, 0).translate(x, y, z), hex);

const WOOD = '#9c6b3f';
/** By stall: the umbrella's colour, then the colours of the goods in its three trays. */
const GOODS = {
  'stall-fruit': ['#c0392b', '#d62828', '#f77f00', '#fcbf49'],
  'stall-veg': ['#2e7d32', '#6a994e', '#d00000', '#6a1b9a'],
  'stall-bread': ['#e9a115', '#c98c4a', '#d9a066', '#b5762f'],
  'stall-spice': ['#1565c0', '#a4161a', '#e0a100', '#6f4518'],
  'stall-cloth': ['#7b2cbf', '#00897b', '#e63946', '#f4a261'],
} as const;

/** An umbrella of eight wedges, the stall's colour and white in turn. Both faces are seen (a two-sided material). */
function umbrella(hex: string) {
  const rim = (i: number) => [Math.sin((i * Math.PI) / 4) * 1.35, 2.25, Math.cos((i * Math.PI) / 4) * 1.35];
  return Array.from({ length: 8 }, (_, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 2.7, 0, ...rim(i), ...rim(i + 1)], 3));
    g.computeVertexNormals();
    return paint(g, i % 2 ? '#f4f1e8' : hex);
  });
}

/** A stall: table with a cloth to the ground, three trays of goods, the umbrella over it. Its front is +Z. */
function stall(code: keyof typeof GOODS) {
  const [shade, ...goods] = GOODS[code];
  const parts = [
    ...umbrella(shade),
    paint(new THREE.CylinderGeometry(0.035, 0.035, 2.7, 5).translate(0, 1.35, -0.2), '#6d6f73'),
    box(1.9, 0.08, 1, WOOD, 0, 0.8, 0.15),
    box(1.9, 0.76, 0.04, '#e8e0d0', 0, 0.38, 0.63),
    box(0.04, 0.76, 0.96, '#e8e0d0', -0.93, 0.38, 0.15),
    box(0.04, 0.76, 0.96, '#e8e0d0', 0.93, 0.38, 0.15),
  ];
  for (const [i, hex] of goods.entries()) {
    const x = (i - 1) * 0.6;
    parts.push(box(0.54, 0.12, 0.7, WOOD, x, 0.9, 0.2));
    for (const [dx, dz] of [
      [-0.13, -0.18],
      [0.13, -0.05],
      [-0.1, 0.14],
      [0.11, 0.22],
    ]) {
      const [gx, gz] = [x + dx, 0.2 + dz];
      if (code === 'stall-bread')
        parts.push(paint(new THREE.CylinderGeometry(0.14, 0.15, 0.07, 8).translate(gx, 1, gz), hex));
      else if (code === 'stall-spice')
        parts.push(paint(new THREE.ConeGeometry(0.13, 0.24, 7).translate(gx, 1.08, gz), hex));
      else if (code === 'stall-cloth')
        parts.push(
          paint(new THREE.CylinderGeometry(0.07, 0.07, 0.24, 6).rotateX(Math.PI / 2).translate(gx, 1.03, gz), hex),
        );
      else parts.push(ball(0.11, hex, gx, 1.03, gz));
    }
  }
  return merged(parts);
}

/** A hand cart (arava) heaped with melons: two wheels and two shafts towards +Z. */
function cart() {
  const wheel = (x: number) =>
    paint(new THREE.CylinderGeometry(0.38, 0.38, 0.07, 10).rotateZ(Math.PI / 2).translate(x, 0.38, 0), '#3b3b3b');
  return merged([
    box(1.1, 0.1, 0.85, WOOD, 0, 0.6, 0),
    box(1.1, 0.22, 0.05, WOOD, 0, 0.73, 0.42),
    box(1.1, 0.22, 0.05, WOOD, 0, 0.73, -0.42),
    wheel(-0.62),
    wheel(0.62),
    box(0.06, 0.06, 0.8, WOOD, -0.4, 0.6, 0.8),
    box(0.06, 0.06, 0.8, WOOD, 0.4, 0.6, 0.8),
    ball(0.19, '#d9b44a', -0.28, 0.82, -0.12),
    ball(0.17, '#9bbf4d', 0.08, 0.8, 0.14),
    ball(0.18, '#d9b44a', 0.33, 0.82, -0.15),
    ball(0.16, '#e2c25a', 0.02, 1.05, -0.02),
  ]);
}

/** Three crates, two below and one above, the top one full. */
function crates() {
  return merged([
    box(0.55, 0.3, 0.4, WOOD, -0.3, 0.15, 0),
    box(0.55, 0.3, 0.4, '#b98a58', 0.3, 0.15, 0.03),
    box(0.55, 0.3, 0.4, WOOD, 0.02, 0.45, 0),
    ball(0.1, '#d62828', -0.14, 0.65, -0.05),
    ball(0.1, '#f77f00', 0.06, 0.65, 0.07),
    ball(0.1, '#d62828', 0.2, 0.65, -0.06),
  ]);
}

/** The codes this file draws itself; every other code of the market is a prop or a plant of ours. */
export const MADE: Record<string, () => THREE.BufferGeometry> = {
  ...Object.fromEntries(Object.keys(GOODS).map((code) => [code, () => stall(code as keyof typeof GOODS)])),
  cart,
  crates,
};

const CENTRE = { x: -3733, z: -1720 };
/**
 * Code, metres east and south of the dome's middle, and the turn (the front, +Z, looks away from the dome). Laid out
 * once on the city of 2026-12-25: clear of paths, trunks, posts and houses, south (the main door's side) first.
 * A stall's seller stands 0.8 m behind it: (x - sin(yaw) * 0.8, z - cos(yaw) * 0.8), facing `yaw`.
 */
const LAYOUT: [string, number, number, number][] = [
  ['prop-bazaar-row', 8.9, 67.4, 0.13],
  ['prop-bazaar-row-2', -8.9, 67.4, -0.13],
  ['prop-bazaar-row-4', -15.9, 66.1, -0.24],
  ['prop-bazaar-row-3', 18.7, 52.8, 0.34],
  ['prop-bazaar-row', -22.7, 64.1, -0.34],
  ['prop-bazaar-row-2', -29.3, 61.4, -0.45],
  ['prop-bazaar-row-4', -25.4, 49.9, -0.47],
  ['prop-bazaar-row-3', -45.2, 69.6, -0.58],
  ['prop-bazaar-row', -45.7, 59.5, -0.65],
  ['prop-bazaar-row-2', 35.2, 43.5, 0.68],
  ['prop-bazaar-row-4', -52.2, 64.5, -0.68],
  ['prop-bazaar-row-3', -51.6, 54.4, -0.76],
  ['stall-fruit', 7.4, 56.5, 0.13],
  ['stall-veg', -12.9, 69.8, -0.18],
  ['stall-bread', 11, 51.8, 0.21],
  ['stall-spice', 13.7, 64.6, 0.21],
  ['stall-cloth', -11.9, 55.8, -0.21],
  ['stall-fruit', 17.1, 63.8, 0.26],
  ['stall-veg', -16.2, 54.7, -0.29],
  ['stall-bread', -20.2, 68.1, -0.29],
  ['stall-spice', 20.4, 62.8, 0.31],
  ['stall-cloth', -20.3, 49, -0.39],
  ['stall-fruit', -27.2, 65.6, -0.39],
  ['stall-veg', 22.8, 47.8, 0.45],
  ['stall-bread', 28.4, 59.6, 0.45],
  ['stall-spice', 31.5, 58, 0.5],
  ['stall-cloth', -33.9, 62.4, -0.5],
  ['stall-fruit', 26.5, 45.9, 0.52],
  ['stall-veg', 28.5, 49.4, 0.52],
  ['stall-bread', -33, 57.2, -0.52],
  ['stall-spice', 34.5, 56.3, 0.55],
  ['stall-cloth', -27.7, 45.2, -0.55],
  ['prop-melon', -7.6, 72.6, -0.1],
  ['prop-melon-2', -17, 71, -0.24],
  ['prop-melon', -24.4, 68.8, -0.34],
  ['prop-melon-2', -31.4, 65.9, -0.45],
  ['prop-tandir', -53.5, 59.5, -0.73],
  ['prop-tandir', -46.7, 46.7, -0.79],
  ['cart', 12.8, 67.3, -0.67],
  ['cart', 22.5, 51.9, 0.74],
  ['crates', -32.6, 59.3, -1.25],
  ['cart', -28.7, 47.8, -0.87],
  ['crates', -42.2, 72.1, -0.58],
  ['crates', -48.5, 56.8, -0.25],
  ['cart', 38.5, 41.4, 1.48],
  ['crates', -55, 61.7, -1.48],
  ['crates', -54.2, 51.4, -1.16],
  ['crates', 13.4, 51.8, 1.01],
  ['crates', -14, 54.9, -0.61],
  ['cart', -18.3, 53.6, 0.11],
  ['crates', 22.7, 62.4, -0.49],
  ['cart', -22.3, 47.7, -0.79],
  ['crates', 20.6, 48.5, 0.85],
  ['cart', 26.2, 60.2, 1.25],
  ['crates', -35.7, 60.9, -0.9],
  ['cart', 28.7, 45.1, 0.52],
  ['crates', 30.7, 48.6, 0.92],
  ['crates', -30.4, 57.5, 0.28],
  ['crates', 36.7, 55.4, -0.25],
  ['crates', -29.4, 43.6, -0.95],
  ['crates', -9.8, 72, -0.1],
  ['crates', -15, 71.9, 0.16],
  ['plant-flowers', 30.8, -40, 1],
  ['plant-flowers-2', 40, -28.2, 2],
  ['plant-flowers-3', 48, -4.4, 3],
  ['plant-flowers-4', 48.8, 16.5, 4],
  ['plant-flowers', 44, 26.4, 5],
  ['plant-flowers-2', 34.1, 37, 6],
  ['plant-flowers-3', 16.5, 49.5, 7],
  ['plant-flowers-4', -20.9, 46.6, 8],
  ['plant-flowers', -34.1, 37.8, 9],
  ['plant-flowers-2', -44, 29, 10],
  ['plant-flowers-3', -49.5, 9.9, 11],
  ['plant-flowers-4', -47.3, -7.7, 12],
  ['plant-flowers', -73.7, 4.4, 13],
  ['plant-flowers-2', -77, -7.7, 14],
  ['plant-flowers-3', -68.2, -13.2, 15],
  ['plant-flowers-4', -82.5, 13.2, 16],
  ['plant-flowers', -34.1, -58.3, 17],
  ['plant-flowers-2', -28.2, -62.7, 18],
  ['plant-flowers-3', -7.7, -66, 19],
  ['plant-flowers-4', 9.9, -67.1, 20],
  ['plant-flowers', 33, -57.2, 21],
];

export const MARKET = LAYOUT.map(([code, x, z, yaw]) => ({ code, x: CENTRE.x + x, z: CENTRE.z + z, yaw }));

/** One bulb under every umbrella and roof, `up` metres over the ground: a row's on its ridge's cord, a stall's before its pole. */
export const bulbs = (things: { code: string; x: number; z: number; yaw: number }[]) =>
  things.flatMap(({ code, x, z, yaw }) => {
    const row = code.startsWith('prop-bazaar-row');
    if (!row && !code.startsWith('stall-')) return [];
    const ahead = row ? 0 : 0.25;
    return [{ code: 'bulb', x: x + Math.sin(yaw) * ahead, z: z + Math.cos(yaw) * ahead, yaw, up: row ? 2.45 : 2.1 }];
  });

/** A glass bulb with half a metre of cord above it. Its middle is the origin. */
export function bulb() {
  return merged([
    paint(new THREE.IcosahedronGeometry(0.07, 1), '#ffd9a0'),
    paint(new THREE.CylinderGeometry(0.006, 0.006, 0.44, 3).translate(0, 0.28, 0), '#222222'),
  ]);
}
