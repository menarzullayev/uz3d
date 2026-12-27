// Chorsu bazaar under its great dome: rings of counters around the fountain column, the gallery with its two stairs
// and the ribbed concrete shell above. It stands inside the outer model (`chorsu.mjs`), in the same frame.
// One set of numbers gives both the model and the walk data (`place`).
import * as THREE from 'three';
import { ornament } from './ornament.mjs';
import { near, out, rotunda } from './rotunda.mjs';
import { textured } from './station.mjs';

const FLOOR = 2.7; // above the terrain under the dome, which rises 2.3 m from south to north
// The inner face. The walking camera trails 4 m behind and must stay inside the outer model's glass (radius 42.6).
const WALL = 38;
const SIDES = 48;
const GALLERY = { inner: 33, y: FLOOR + 5 };
const WINDOWS = [9.5, 11.8]; // the clerestory band under the shell
const APEX = 28.5; // under the outer dome, coffers included
const STAIRS = [Math.PI / 2, (Math.PI * 3) / 2]; // east and west
const STAIR = { from: 24, half: 2 };
const DOORS = [0, Math.PI]; // south and north
const AISLES = 8;
const RINGS = [10, 15.5, 21, 25.6]; // radii of the counter rings
const COUNTER = { long: 2.7, deep: 1.1, high: 0.95 };
const POOL = 5;
const GOODS = ['#9e3b35', '#e8dcc0', '#c9821f', '#4f7f3a', '#7a3f2a', '#d8b23a'];

const HALL = { sides: SIDES, wall: WALL, floor: FLOOR, gallery: GALLERY, stair: STAIR, stairs: STAIRS, doors: DOORS };

/** Where every counter of the ground floor stands: the aisles stay open, and so does the foot of each stair. */
function counters() {
  const all = [];
  for (const r of RINGS)
    for (let s = 0; s < AISLES; s++) {
      const gap = 1.8 / r;
      const [from, to] = [(s / AISLES) * Math.PI * 2 + gap, ((s + 1) / AISLES) * Math.PI * 2 - gap];
      const n = Math.floor(((to - from) * r) / (COUNTER.long + 0.25));
      for (let i = 0; i < n; i++) {
        const a = from + ((i + 0.5) / n) * (to - from);
        if (r > STAIR.from - 2 && near(a, STAIRS, (STAIR.half + 2.5) / r)) continue;
        all.push({ a, r });
      }
    }
  return all;
}

export default async function chorsuInside(k) {
  const hall = rotunda(HALL);
  const flat = (...args) => hall.flat(k, ...args);
  const panel = (...args) => hall.panel(k, ...args);
  const { width } = hall;

  // The floor: a patterned disc.
  k.cylinder(WALL, WALL, FLOOR, SIDES, '#b9ad97');
  for (const [i, r] of [6, 12.5, 18.5, 24, 30, 36].entries())
    flat(r, r + 0.9, FLOOR + 0.008, i % 2 ? '#6e6455' : '#8d8270');
  for (let s = 0; s < AISLES; s++) {
    const a = (s / AISLES) * Math.PI * 2;
    const [x, z] = out(a, (POOL + WALL) / 2);
    k.add(
      new THREE.PlaneGeometry(0.5, WALL - POOL - 1).rotateX(-Math.PI / 2),
      '#8d8270',
      [x, FLOOR + 0.016, z],
      [0, a, 0],
    );
  }

  // The outer wall: shop fronts below and above the gallery, bright doorways, the clerestory windows.
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2;
    const door = near(a, DOORS, Math.PI / SIDES + 0.01);
    panel(a, WALL, FLOOR, WINDOWS[0], width(WALL), '#d6cfbd');
    panel(a, WALL - 0.02, FLOOR, FLOOR + 3, width(WALL) - 1, door ? '#e4f1f7' : '#4a3f33');
    if (!door) {
      panel(a, WALL - 0.015, FLOOR + 3.1, FLOOR + 3.7, width(WALL) - 1.2, GOODS[(i * 5) % GOODS.length]);
      panel(a, WALL - 0.02, GALLERY.y, GALLERY.y + 1.5, width(WALL) - 1.4, '#5a4d3d');
    }
    panel(a, WALL, WINDOWS[0], WINDOWS[1], width(WALL), '#f2f7f9');
    panel(a + Math.PI / SIDES, WALL - 0.3, WINDOWS[0], WINDOWS[1], 0.35, '#c9c4b6');
  }
  for (const y of WINDOWS) flat(WALL - 0.45, WALL, y, '#e9e5da', y === WINDOWS[0]);
  for (const a of DOORS) {
    const [x, z] = out(a, WALL - 0.015);
    k.text('CHORSU', 0.7, '#1f4f8f', [x, FLOOR + 3.6, z], [0, a + Math.PI, 0]);
  }

  // The gallery on its columns with small stalls along the wall, and the two stairs up to it.
  hall.drawGallery(k, { floor: '#a49b89', under: '#d9d4c6', edge: '#efebe0', rail: '#3d4245', column: '#e3dfd2' });
  // Every fourth stall up there sells cloth: bolts of adras on it and a length hung behind.
  const silk = [];
  const cloth = (w, h, d, a, [x, z], y) =>
    silk.push({
      shape: new THREE.BoxGeometry(w, h, d).rotateY(a).translate(x, y + h / 2, z),
      uv: (u, v) => [u * w, v * Math.max(h, 0.5)],
    });
  for (let i = 0; i < SIDES; i++) {
    const a = hall.middle(i);
    if (near(a, DOORS, 0.12)) continue;
    const [x, z] = out(a, WALL - 1);
    k.box(2.6, 0.9, 0.9, '#cfc6b0', [x, GALLERY.y, z], [0, a, 0]);
    if (i % 4 === 1) cloth(2.4, 0.85, 0.04, a, out(a, WALL - 0.05), GALLERY.y + 0.95);
    for (const [j, side] of [-0.8, 0, 0.8].entries()) {
      const at = out(a, WALL - 1, side);
      if (i % 4 === 1) cloth(0.7, 0.25, 0.7, a, at, GALLERY.y + 0.9);
      else k.box(0.7, 0.25, 0.7, GOODS[(i + j * 2) % GOODS.length], [at[0], GALLERY.y + 0.9, at[1]], [0, a, 0]);
    }
  }
  hall.drawStairs(k, ['#b7b1a3', '#a7a193'], '#3d4245');

  // Counters with their wares.
  for (const [n, { a, r }] of counters().entries()) {
    const [x, z] = out(a, r);
    const { long, deep, high } = COUNTER;
    k.box(long, high, deep, '#ece9e1', [x, FLOOR, z], [0, a, 0]);
    k.box(long + 0.1, 0.07, deep + 0.1, '#7d8488', [x, FLOOR + high, z], [0, a, 0]);
    for (const [j, side] of [-0.85, 0, 0.85].entries()) {
      const [gx, gz] = out(a, r, side);
      k.box(
        0.7,
        0.12 + ((n + j) % 3) * 0.08,
        deep - 0.3,
        GOODS[(n * 7 + j * 3) % GOODS.length],
        [gx, FLOOR + high, gz],
        [0, a, 0],
      );
    }
  }

  // The fountain and its flared column with blue bands.
  k.cylinder(POOL, POOL, 0.55, 24, '#c9d1d4', [0, FLOOR, 0]);
  flat(0, POOL - 0.4, FLOOR + 0.56, '#3f8fbf', true, 24);
  k.turned(
    [
      [1.3, 0],
      [1.15, 7.5],
      [1.6, 9],
      [3, 10.6],
      [3.1, 11.2],
      [0.05, 11.5],
    ],
    8,
    '#f1eee5',
    [0, FLOOR, 0],
  );
  for (const y of [1.6, 2.5, 3.4]) k.cylinder(1.31, 1.33, 0.45, 8, '#2f5fae', [0, FLOOR + y, 0]);

  // The shell: a lattice of triangles, each one a shallow coffer.
  const rings = 7;
  const columns = SIDES / 2;
  const node = (i, j) => {
    const phi = (j / rings) * (Math.PI / 2) * 0.93;
    const [x, z] = out(((i + j / 2) / columns) * Math.PI * 2, WALL * Math.cos(phi));
    return new THREE.Vector3(x, WINDOWS[1] + (APEX - WINDOWS[1]) * Math.sin(phi), z);
  };
  // The three faces of a coffer in three tones, so that the lattice reads without a sun.
  const tones = ['#f1eee6', '#dcd8cd', '#c6c1b5'];
  const faces = tones.map(() => []);
  const coffer = (a, b, c) => {
    const centre = a.clone().add(b).add(c).divideScalar(3);
    centre.add(new THREE.Vector3(centre.x, centre.y - WINDOWS[1], centre.z).normalize().multiplyScalar(1));
    for (const [n, [p, q]] of [
      [a, b],
      [b, c],
      [c, a],
    ].entries()) {
      // Wound to face inwards and down.
      const facing = q.clone().sub(p).cross(centre.clone().sub(p));
      const inward = new THREE.Vector3(-p.x, WINDOWS[1] - p.y, -p.z);
      faces[n].push(...(facing.dot(inward) > 0 ? [p, q, centre] : [q, p, centre]));
    }
  };
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < columns; i++) {
      coffer(node(i, j), node(i + 1, j), node(i, j + 1));
      coffer(node(i + 1, j), node(i + 1, j + 1), node(i, j + 1));
    }
  for (const [n, points] of faces.entries()) {
    const shell = new THREE.BufferGeometry().setFromPoints(points);
    shell.computeVertexNormals();
    k.add(shell, tones[n]);
  }
  // The lantern that closes the top.
  const top = node(0, rings);
  flat(0, Math.hypot(top.x, top.z) + 0.1, top.y, '#fbf6e2', false, columns);

  const doc = k.document();
  const { colour } = await ornament({ pattern: 'adras', palette: 'silk' });
  textured(doc, 'paintings', colour, silk);
  return doc;
}

export function place(spec) {
  const door = { top: APEX + 4, street: 46.8, inside: WALL - 1 };
  return rotunda(HALL).walkData(spec, door, ({ block, post, bands }) => {
    const { middle } = rotunda(HALL);
    for (let i = 0; i < SIDES; i++) {
      const a = middle(i);
      if (!near(a, DOORS, 0.12)) block(bands.upper, a, WALL - 1, 2.6, 0.9);
    }
    for (const { a, r } of counters()) block(bands.ground, a, r, COUNTER.long, COUNTER.deep);
    post(bands.ground, POOL);
  });
}
