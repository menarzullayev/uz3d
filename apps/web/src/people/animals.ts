// Animals of the city: flocks of pigeons on the squares, and by some residential streets a cat, a dog or a pair of
// mynas. One instanced mesh for each kind; legs, head and wings move in its shader. Drawn by this client only: where
// they live follows from the street's id, and they keep out of the way of every car and player.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { beast, PART } from './beasts.ts';
import { giveWay, type Mover } from './dodge.ts';
import { random } from './looks.ts';
import { type Around, barred, close, nearby, number, onRoad, type Road, within } from './mahalla.ts';

export type Species = 'pigeon' | 'myna' | 'cat' | 'dog';
const SPECIES: readonly Species[] = ['pigeon', 'myna', 'cat', 'dog'];

/** `beat`: how far it strays from home, m. `speed`: walking, m/s. `scare`: how near somebody may come, m. */
const HABITS = {
  pigeon: { beat: 1.5, speed: 0.35, scare: 3, hip: 0.07 },
  myna: { beat: 2, speed: 0.5, scare: 2.5, hip: 0.06 },
  cat: { beat: 5, speed: 0.6, scare: 1.8, hip: 0.17 },
  dog: { beat: 9, speed: 0.9, scare: 1.2, hip: 0.34 },
} as const;
const bird = (kind: Species) => kind === 'pigeon' || kind === 'myna';

/** Where it lives, and the way its beat runs from there (a unit vector). */
export interface Home {
  key: string;
  kind: Species;
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** The yard walls and waters round its beat: it is not pushed over them. */
  barriers?: Pick<Around, 'walls' | 'water'>;
}
export interface Animal {
  home: Home;
  x: number;
  z: number;
  /** Above the ground, m. */
  up: number;
  yaw: number;
  state: 'rest' | 'walk' | 'flee' | 'fly';
  /** Seconds left of it. */
  left: number;
  /** Where it walks to, m along its beat from home. */
  goal: number;
  /** Of its legs or wings. */
  phase: number;
}

export const animal = (home: Home): Animal => ({
  home,
  x: home.x,
  z: home.z,
  up: 0,
  yaw: Math.atan2(home.dx, home.dz),
  state: 'rest',
  left: 1,
  goal: 0,
  phase: number(home.key) % 7,
});

/** How far off the nearest thing is, m: a moving car counts as a second's drive nearer. */
function gap(movers: Mover[], x: number, z: number): [number, Mover | undefined] {
  let best = Number.POSITIVE_INFINITY;
  let who: Mover | undefined;
  for (const m of movers) {
    const d = Math.hypot(m.x - x, m.z - z) - m.halfLength - Math.abs(m.speed);
    if (d < best) [best, who] = [d, m];
  }
  return [best, who];
}

export function step(a: Animal, dt: number, movers: Mover[], rnd: () => number) {
  const { home } = a;
  const habit = HABITS[home.kind];
  a.left -= dt;
  const [near, threat] = gap(movers, a.x, a.z);

  if (bird(home.kind)) {
    if (a.state !== 'fly' && near < habit.scare) {
      a.state = 'fly';
      a.left = 3 + 3 * rnd();
    }
    if (a.state === 'fly') {
      a.phase += 22 * dt;
      // Up and round until somebody has had their time and nobody stands where it would land.
      if (a.left > 0 || gap(movers, home.x, home.z)[0] < habit.scare + 1) {
        a.up = Math.min(4, a.up + 3 * dt);
        a.yaw += 1.4 * dt;
      } else {
        a.up = Math.max(0, a.up - 1.5 * dt);
        a.yaw = Math.atan2(home.x - a.x, home.z - a.z);
        if (a.up === 0 && Math.hypot(home.x - a.x, home.z - a.z) < 0.5) {
          a.state = 'rest';
          a.left = 2 + 4 * rnd();
          return;
        }
      }
      // Round the flock at 3 m/s; home stops on the spot.
      const s = a.up === 0 ? Math.min(3 * dt, Math.hypot(home.x - a.x, home.z - a.z)) : 3 * dt;
      a.x += Math.sin(a.yaw) * s;
      a.z += Math.cos(a.yaw) * s;
      return;
    }
  } else if (threat && near < habit.scare) {
    // Away along its own beat, not across the street.
    a.state = 'flee';
    a.left = 3;
    a.goal = (a.x - threat.x) * home.dx + (a.z - threat.z) * home.dz < 0 ? -habit.beat : habit.beat;
  }

  if (a.left <= 0) {
    if (a.state === 'rest') {
      a.state = 'walk';
      a.left = 8;
      a.goal = (2 * rnd() - 1) * habit.beat;
    } else {
      a.state = 'rest';
      a.left = 2 + 8 * rnd();
    }
  }
  let [x, z] = [a.x, a.z];
  if (a.state !== 'rest') {
    const [tx, tz] = [home.x + home.dx * a.goal, home.z + home.dz * a.goal];
    const far = Math.hypot(tx - x, tz - z);
    const s = Math.min(far, habit.speed * (a.state === 'flee' ? 3 : 1) * dt);
    if (far < 0.05) {
      // Cornered at the end of its beat it stays standing: a long rest is drawn lying down.
      a.left = a.state === 'flee' ? 2 : 2 + 8 * rnd();
      a.state = 'rest';
    } else {
      a.yaw = Math.atan2(tx - x, tz - z);
      x += Math.sin(a.yaw) * s;
      z += Math.cos(a.yaw) * s;
      a.phase += (s / habit.hip) * 1.8;
    }
  }
  // A bird has flown off before anything reaches it; the others step aside as passers-by do.
  if (!bird(home.kind)) [x, z] = giveWay(a, { x, z }, movers, dt);
  // Not through a wall or into the water, whoever comes.
  if (home.barriers && barred(x, z, home.barriers, 0.3)) [x, z] = [a.x, a.z];
  a.x = x;
  a.z = z;
}

/** Metres of street to one chance of an animal. */
const EVERY = 50;

/** A cat, a dog or two mynas at one place in three along the pavements of a residential street. */
export function homesOf(
  { id, width, line }: Road,
  outlines: number[][],
  roads: Road[] = [],
  ground: Pick<Around, 'walls' | 'water'> = {},
): Home[] {
  const out: Home[] = [];
  let next = random(number(`animals ${id}`))() * EVERY;
  let from = 0;
  let spot = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ex, ez] = [line[i + 2] - line[i], line[i + 3] - line[i + 1]];
    const length = Math.hypot(ex, ez);
    for (; next < from + length; next += EVERY) {
      const rnd = random(number(`animal ${id} ${spot++}`));
      const what = rnd();
      if (what >= 0.33) continue;
      const kind: Species = what < 0.14 ? 'cat' : what < 0.2 ? 'dog' : 'myna';
      const [dx, dz] = [ex / length, ez / length];
      const off = (rnd() < 0.5 ? 1 : -1) * (width / 2 + 1.2);
      const x = line[i] + dx * (next - from) - dz * off;
      const z = line[i + 1] + dz * (next - from) + dx * off;
      const walls = outlines.filter((ring) => close(ring, x, z, HABITS[kind].beat));
      const near = roads.filter((r) => close(r.line, x, z, HABITS[kind].beat + r.width));
      const barriers = nearby(ground, x, z, HABITS[kind].beat + 1);
      const taken = (at: number) => {
        const [px, pz] = [x + dx * at, z + dz * at];
        // The carriageway only: a street's pavements, its own too, are where they live.
        return (
          walls.some((ring) => within(px, pz, ring)) ||
          near.some((r) => onRoad(px, pz, { ...r, lanes: undefined })) ||
          barred(px, pz, barriers, 0.6)
        );
      };
      // Its whole beat, looked at every metre or so: a street may not slip between.
      const { beat } = HABITS[kind];
      if (Array.from({ length: 19 }, (_, k) => (beat * (k - 9)) / 9).some(taken)) continue;
      for (let n = 0; n < (kind === 'myna' ? 2 : 1); n++)
        out.push({ key: `${id} ${spot} ${n}`, kind, x: x + dx * n * 0.6, z: z + dz * n * 0.6, dx, dz, barriers });
    }
    from += length;
  }
  return out;
}

/** Open ground where pigeons live: before the Chorsu dome, by Hazrati Imam, on Amir Temur square. */
export const SQUARES: readonly (readonly [number, number])[] = [
  [-3733, -1662],
  [-3340, -2925],
  [-14, 7],
];
/** The pigeons of a square: the same everywhere and every time. */
export function flock([x, z]: readonly [number, number], count: number): Home[] {
  const rnd = random(number(`pigeons ${x} ${z}`));
  return Array.from({ length: count }, (_, n) => {
    const [a, r, way] = [rnd() * 7, 4 * Math.sqrt(rnd()), rnd() * 7];
    return {
      key: `${x} ${z} ${n}`,
      kind: 'pigeon',
      x: x + r * Math.sin(a),
      z: z + r * Math.cos(a),
      dx: Math.sin(way),
      dz: Math.cos(way),
    };
  });
}

function piece(g: THREE.BufferGeometry, colour: number, part: number, x: number, y: number, z: number) {
  const out = g.index ? g.toNonIndexed() : g;
  out.translate(x, y, z);
  out.deleteAttribute('uv');
  out.computeVertexNormals();
  const n = out.getAttribute('position').count;
  const c = new THREE.Color(colour);
  out.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3),
  );
  out.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
  return out;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const blob = (rx: number, ry: number, rz: number) => new THREE.IcosahedronGeometry(1, 0).scale(rx, ry, rz);

function fowl(body: number, head: number, beak: number, legs: number, size: number) {
  const { leg, other, wing } = PART;
  return mergeGeometries([
    piece(blob(0.085, 0.075, 0.14), body, PART.body, 0, 0.13, 0),
    piece(blob(0.045, 0.05, 0.05), head, PART.head, 0, 0.22, 0.11),
    piece(box(0.018, 0.018, 0.04), beak, PART.head, 0, 0.215, 0.17),
    piece(box(0.08, 0.018, 0.11), head, PART.body, 0, 0.14, -0.17),
    piece(box(0.012, 0.07, 0.015), legs, leg, 0.03, 0.035, 0),
    piece(box(0.012, 0.07, 0.015), legs, other, -0.03, 0.035, 0),
    piece(box(0.25, 0.012, 0.12), head, wing, 0.165, 0.165, -0.01),
    piece(box(0.25, 0.012, 0.12), head, wing, -0.165, 0.165, -0.01),
  ]).scale(size, size, size);
}

/** `far`: fewer triangles, for a dog or cat that is some way off; birds are small as they are. */
export function shape(kind: Species, far = false): THREE.BufferGeometry {
  if (kind === 'pigeon') return fowl(0x8a8f99, 0x565f6c, 0x33302c, 0xb5533c, 1);
  if (kind === 'myna') return fowl(0x5a4332, 0x191614, 0xe0a526, 0xe0a526, 0.85);
  return beast(kind, far);
}

/** Fur, as tints. */
const COATS = {
  pigeon: [0xffffff, 0xd9d9d9, 0xb9b4ae],
  myna: [0xffffff],
  cat: [0xd9883d, 0x9a9a9a, 0xf1ece2, 0x4a4a4a],
  dog: [0xd6b27a, 0xc8a068, 0xe2c596],
};

/**
 * Per animal `pose`: the legs' phase, how far they swing (below 0: lying down), how far the head is down, and the
 * wings' angle (above 8: folded). A leg swings at the hip and bends at the knee as it comes forward; the back sways
 * with the step. Lying, the legs are stretched out ahead and the body is on the ground.
 */
function animate(material: THREE.Material, hip: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.hip = { value: hip };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float part; attribute float pivot; attribute vec4 pose; uniform float hip;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (part == 1.0 || part == 2.0) {
          float at = pose.x + (part - 1.0) * 3.14159;
          float a = pose.y < 0.0 ? 1.5 : sin(at) * pose.y;
          float b = pose.y < 0.0 ? 0.0 : max(0.0, cos(at) * pose.y) * 1.4;
          // Height and reach from the hip; a bird's legs have their hip at 0 reach.
          vec2 leg = vec2(transformed.y - hip, transformed.z - pivot);
          if (leg.x < -0.45 * hip) {
            vec2 k = leg + vec2(0.45 * hip, 0.0);
            leg = vec2(k.x * cos(b) - k.y * sin(b), k.y * cos(b) + k.x * sin(b)) - vec2(0.45 * hip, 0.0);
          }
          leg = vec2(leg.x * cos(a) + leg.y * sin(a), leg.y * cos(a) - leg.x * sin(a));
          transformed.yz = vec2(hip, pivot) + leg;
        } else {
          if (part == 3.0) transformed.yz += pose.z * hip * vec2(-1.0, 0.4);
          if (part == 4.0) {
            if (pose.w > 8.0) { transformed.x *= 0.3; transformed.y -= 0.01; }
            else transformed.y += abs(transformed.x) * sin(pose.w);
          }
        }
        if (pose.y < 0.0) transformed.y -= hip * 0.8;
        transformed.x += sin(pose.x + transformed.z * 6.0) * hip * 0.12 * max(pose.y, 0.0);`,
      );
  };
}

const MOST = {
  low: { pigeon: 24, myna: 8, cat: 6, dog: 4 },
  mid: { pigeon: 36, myna: 12, cat: 9, dog: 6 },
  high: { pigeon: 48, myna: 16, cat: 12, dog: 8 },
};
/** Metres from the camera within which they are there. */
const RANGE = { low: 45, mid: 80, high: 120 };
/** Metres beyond which the dog and the cat are drawn with about a hundred triangles. */
const FAR = { low: 12, mid: 18, high: 25 };

export interface Options {
  tier: keyof typeof MOST;
  /** The city's hour of the day. */
  hour: () => number;
  movers?: (dt: number) => Mover[];
  /** A surface of the stage's, with vertex colours. */
  material: () => THREE.Material;
  /** Those that somebody else moves (company.ts): drawn with the others. */
  led?: readonly Animal[];
}

export function startAnimals(
  scene: THREE.Scene,
  land: { version: number; around(): Around; floor(x: number, z: number): number },
  camera: { position: THREE.Vector3 },
  { tier, hour, movers, material, led = [] }: Options,
) {
  // By kind: the near shape and, for the beasts, the far one.
  const meshes = Object.fromEntries(
    SPECIES.map((kind) => {
      const surface = material();
      animate(surface, HABITS[kind].hip);
      const shapes = (bird(kind) ? [false] : [false, true]).map((far) => {
        const geometry = shape(kind, far);
        geometry.setAttribute('pose', new THREE.InstancedBufferAttribute(new Float32Array(4 * MOST[tier][kind]), 4));
        const mesh = new THREE.InstancedMesh(geometry, surface, MOST[tier][kind]);
        mesh.name = far ? `${kind}-far` : kind;
        // Near and far share a material: both have colours from the start, or the shader is chosen anew each frame.
        mesh.setColorAt(0, new THREE.Color());
        mesh.count = 0;
        mesh.frustumCulled = false; // the instances are far apart
        scene.add(mesh);
        return mesh;
      });
      return [kind, shapes];
    }),
  ) as Record<Species, THREE.InstancedMesh[]>;
  const all = Object.values(meshes).flat();

  const rnd = random(5);
  const perSquare = Math.floor(MOST[tier].pigeon / 3);
  const flocks = SQUARES.flatMap((square) => flock(square, perSquare));
  let built = -1;
  let streets: Home[] = [];
  let there: Animal[] = [];
  let due = 0;
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const P = new THREE.Vector3();
  const S = new THREE.Vector3(1, 1, 1);
  const colour = new THREE.Color();

  /** Who is near the camera now; those already there stay as they are. */
  function choose() {
    if (land.version !== built) {
      built = land.version;
      const around = land.around();
      streets = around.homes.flatMap((road) => homesOf(road, around.outlines, around.roads, around));
    }
    const { x, z } = camera.position;
    const known = new Map(there.map((a) => [a.home.key, a]));
    const counts = { pigeon: 0, myna: 0, cat: 0, dog: 0 };
    there = [...flocks, ...streets]
      .map((home) => ({ home, away: Math.hypot(home.x - x, home.z - z) }))
      .filter(({ away }) => away < RANGE[tier])
      .sort((a, b) => a.away - b.away)
      .filter(({ home }) => counts[home.kind]++ < MOST[tier][home.kind])
      .map(({ home }) => known.get(home.key) ?? animal(home));
  }

  return {
    update(dt: number) {
      if ((due -= dt) <= 0) {
        due = 1;
        choose();
      }
      const now = movers?.(dt) ?? [];
      const h = hour();
      const night = h < 6 || h >= 20;
      for (const mesh of all) mesh.count = 0;
      for (const a of [...led, ...there]) {
        const { kind } = a.home;
        if (night && bird(kind)) continue; // gone to roost
        if (!led.includes(a)) step(a, Math.min(dt, 0.1), now, rnd);
        const far = Math.hypot(a.x - camera.position.x, a.z - camera.position.z) > FAR[tier];
        const mesh = meshes[kind][far ? meshes[kind].length - 1 : 0];
        if (mesh.count === MOST[tier][kind]) continue;
        const i = mesh.count++;
        P.set(a.x, land.floor(a.x, a.z) + a.up, a.z);
        mesh.setMatrixAt(i, M.compose(P, Q.setFromAxisAngle(UP, a.yaw), S));
        const coats = COATS[kind];
        mesh.setColorAt(i, colour.setHex(coats[number(a.home.key) % coats.length]));
        const moving = a.state === 'walk' || a.state === 'flee';
        // A dog that rests long lies down, as does every one at night.
        const lies = !moving && !bird(kind) && (kind === 'dog' ? night || a.left > 3 : a.left > 6);
        const pecks = bird(kind) && a.state === 'rest' ? Math.max(0, Math.sin(a.left * 5 + i)) ** 4 : 0;
        mesh.geometry
          .getAttribute('pose')
          .setXYZW(i, a.phase, lies ? -1 : moving ? 0.5 : 0, pecks, a.state === 'fly' ? Math.sin(a.phase) * 0.9 : 9);
      }
      for (const mesh of all) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.geometry.getAttribute('pose').needsUpdate = true;
      }
    },
  };
}
