// Chorsu bazaar under its great dome: rings of counters around the fountain column, the gallery with its two stairs
// and the ribbed concrete shell above. It stands inside the outer model (`chorsu.mjs`), in the same frame.
// One set of numbers gives both the model and the walk data (`place`).
import * as THREE from 'three';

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

const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The point `r` out from the axis at angle `a` (0 towards +z) and `side` metres to its left. */
const out = (a, r, side = 0) => [Math.sin(a) * r + Math.cos(a) * side, Math.cos(a) * r - Math.sin(a) * side];
const near = (a, list, within) => list.some((b) => Math.abs(turn(a - b)) < within);

/** The railing over segment `i`: open where a stair arrives, and only as wide as the stair. */
function railing(i) {
  const r = GALLERY.inner + 0.1;
  const step = (Math.PI * 2) / SIDES;
  let pieces = [[i * step, (i + 1) * step]];
  for (const s of STAIRS)
    pieces = pieces.flatMap(([a, b]) =>
      [
        [a, Math.min(b, s - STAIR.half / r)],
        [Math.max(a, s + STAIR.half / r), b],
      ].filter(([from, to]) => to - from > 0.001),
    );
  return pieces.map(([a, b]) => ({ a: (a + b) / 2, r, long: (b - a) * r }));
}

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

export default function chorsuInside(k) {
  const flat = (from, to, y, colour, up = true, sides = SIDES) =>
    k.add(new THREE.RingGeometry(from, to, sides), colour, [0, y, 0], [up ? -Math.PI / 2 : Math.PI / 2, 0, 0]);
  /** A panel `w` wide on a ring of radius `r`, facing the centre. */
  const panel = (a, r, y0, y1, w, colour) => {
    const [x, z] = out(a, r);
    k.add(new THREE.PlaneGeometry(w, y1 - y0), colour, [x, (y0 + y1) / 2, z], [0, a + Math.PI, 0]);
  };
  const width = (r) => 2 * r * Math.sin(Math.PI / SIDES);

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

  // The gallery: floor, edge, columns under it, railing with a gap at each stair, small stalls along the wall.
  flat(GALLERY.inner, WALL, GALLERY.y, '#a49b89');
  flat(GALLERY.inner, WALL, GALLERY.y - 0.35, '#d9d4c6', false);
  for (let i = 0; i < SIDES; i++) {
    const a = ((i + 0.5) / SIDES) * Math.PI * 2;
    panel(a, GALLERY.inner, GALLERY.y - 0.35, GALLERY.y, width(GALLERY.inner), '#efebe0');
    for (const { a: at, r, long } of railing(i)) {
      const [x, z] = out(at, r);
      k.box(long, 0.09, 0.09, '#3d4245', [x, GALLERY.y + 1.05, z], [0, at, 0]);
      for (const side of [0.05 - long / 2, long / 2 - 0.05]) {
        const [px, pz] = out(at, r, side);
        k.box(0.07, 1.05, 0.07, '#3d4245', [px, GALLERY.y, pz], [0, at, 0]);
      }
    }
    if (i % 2 === 0) {
      const [x, z] = out(a, GALLERY.inner + 0.45);
      k.cylinder(0.28, 0.28, GALLERY.y - 0.35 - FLOOR, 8, '#e3dfd2', [x, FLOOR, z]);
    }
    if (!near(a, DOORS, 0.12)) {
      const [x, z] = out(a, WALL - 1);
      k.box(2.6, 0.9, 0.9, '#cfc6b0', [x, GALLERY.y, z], [0, a, 0]);
      for (const [j, side] of [-0.8, 0, 0.8].entries()) {
        const [gx, gz] = out(a, WALL - 1, side);
        k.box(0.7, 0.25, 0.7, GOODS[(i + j * 2) % GOODS.length], [gx, GALLERY.y + 0.9, gz], [0, a, 0]);
      }
    }
  }

  // The two stairs, radial, with solid steps and a balustrade.
  const steps = 26;
  const run = (GALLERY.inner - STAIR.from) / steps;
  for (const a of STAIRS) {
    for (let i = 0; i < steps; i++) {
      const [x, z] = out(a, STAIR.from + run * (i + 0.5));
      const high = ((GALLERY.y - FLOOR) * (i + 1)) / steps;
      k.box(STAIR.half * 2, high, run, i % 2 ? '#a7a193' : '#b7b1a3', [x, FLOOR, z], [0, a, 0]);
    }
    for (const side of [-STAIR.half, STAIR.half]) {
      const foot = out(a, STAIR.from, side);
      const head = out(a, GALLERY.inner, side);
      const points = [
        [foot[0], FLOOR + 1, foot[1]],
        [head[0], GALLERY.y + 1, head[1]],
      ];
      k.tube(points, [0.07, 0.07], 4, '#3d4245');
      for (const [x, y, z] of points) k.box(0.1, y - FLOOR, 0.1, '#3d4245', [x, FLOOR, z]);
    }
  }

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
}

/**
 * The walk data of the place, in city metres. `decks` are floor and stair triangles, `walls` closed outlines
 * that stop feet between the two heights `y`.
 */
export function place(spec) {
  const round = (n) => Math.round(n * 100) / 100 + 0; // -0 would not survive the file
  const world = ([x, z]) => [round(spec.at[0] + x), round(spec.at[1] + z)];
  const level = (y) => round(spec.ground + y);
  const decks = [];
  const triangle = (a, b, c) => {
    for (const [point, y] of [a, b, c]) {
      const [x, z] = world(point);
      decks.push(x, level(y), z);
    }
  };
  const quad = (a, b, c, d) => {
    triangle(a, b, c);
    triangle(a, c, d);
  };
  const rim = (i, r) => out((i / SIDES) * Math.PI * 2, r);
  for (let i = 0; i < SIDES; i++) {
    triangle([[0, 0], FLOOR], [rim(i, WALL), FLOOR], [rim(i + 1, WALL), FLOOR]);
    quad(
      [rim(i, GALLERY.inner), GALLERY.y],
      [rim(i, WALL), GALLERY.y],
      [rim(i + 1, WALL), GALLERY.y],
      [rim(i + 1, GALLERY.inner), GALLERY.y],
    );
  }
  const { from, half } = STAIR;
  for (const a of STAIRS)
    quad(
      [out(a, from, -half), FLOOR],
      [out(a, from, half), FLOOR],
      [out(a, GALLERY.inner + 0.1, half), GALLERY.y],
      [out(a, GALLERY.inner + 0.1, -half), GALLERY.y],
    );

  const walls = [];
  const wall = ([low, high], corners) => walls.push({ y: [level(low), level(high)], outline: corners.flatMap(world) });
  /** A box turned to angle `a`, `r` out from the axis. */
  const block = (band, a, r, long, deep) =>
    wall(band, [
      out(a, r - deep / 2, -long / 2),
      out(a, r - deep / 2, long / 2),
      out(a, r + deep / 2, long / 2),
      out(a, r + deep / 2, -long / 2),
    ]);
  const ground = [FLOOR - 0.5, FLOOR + 2.5];
  const upper = [GALLERY.y - 0.5, GALLERY.y + 2.5];
  const both = [FLOOR - 0.5, GALLERY.y + 2.5];
  for (let i = 0; i < SIDES; i++) {
    const a = ((i + 0.5) / SIDES) * Math.PI * 2;
    block(both, a, WALL * Math.cos(Math.PI / SIDES) - 0.05, 2 * WALL * Math.sin(Math.PI / SIDES) + 0.1, 0.1);
    for (const piece of railing(i)) block(upper, piece.a, piece.r, piece.long + 0.05, 0.1);
    if (i % 2 === 0 && !near(a, STAIRS, (half + 0.3) / GALLERY.inner))
      block(ground, a, GALLERY.inner + 0.45, 0.55, 0.55);
    if (!near(a, DOORS, 0.12)) block(upper, a, WALL - 1, 2.6, 0.9);
  }
  for (const a of STAIRS) {
    const mid = (from + GALLERY.inner) / 2;
    for (const side of [-half, half])
      wall(both, [
        out(a, from, side - 0.05),
        out(a, from, side + 0.05),
        out(a, GALLERY.inner, side + 0.05),
        out(a, GALLERY.inner, side - 0.05),
      ]);
    // Nobody walks under the stair from behind.
    block(ground, a, mid + (GALLERY.inner - from) / 2, half * 2, 0.1);
  }
  for (const { a, r } of counters()) block(ground, a, r, COUNTER.long, COUNTER.deep);
  wall(
    ground,
    Array.from({ length: 16 }, (_, i) => out((i / 16) * Math.PI * 2, POOL)),
  );

  return {
    // The inside is drawn while the camera is below this height and near the floor plan.
    top: level(APEX + 4),
    doors: DOORS.map((a) => {
      const [x, z] = world(out(a, 46.8));
      const [ix, iz] = world(out(a, WALL - 1));
      return {
        street: { x, z, yaw: round(turn(a)) },
        inside: { x: ix, y: level(FLOOR), z: iz, yaw: round(turn(a + Math.PI)) },
      };
    }),
    decks,
    walls,
  };
}
