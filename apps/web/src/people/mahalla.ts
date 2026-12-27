// Mahalla life beside the residential streets of the streamed city: men over tea at a choyxona table, a baker at the
// tandoor, and here and there a wedding of an evening. Which street has one, and where, follows from the street's id
// alone, so everybody sees the same.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tashkentHour } from '../../../game/src/life/walkers.ts';
import type { Crowd, Person } from './crowd.ts';
import type { Box } from './foot.ts';
import { type Kind, lookFor, random } from './looks.ts';
import { unseen } from './pedestrians.ts';
import type { Role, Speaker } from './talk.ts';

export interface Spot {
  id: number;
  kind: 'choyxona' | 'tandir' | 'toy';
  x: number;
  z: number;
  /** Towards its street, radians. */
  yaw: number;
}
export interface Road {
  id: string;
  width: number;
  /** x, z pairs in the city. */
  line: number[];
  /** Lanes each way; none for a footway. */
  lanes?: number[];
}
/** What the tiles held have round a place: every road and footway, the residential streets, walls and tree trunks. */
export interface Around {
  roads: Road[];
  homes: Road[];
  outlines: number[][];
  trunks: number[];
}

/** Metres from the camera within which the furniture is there, and people at it, and at how many places. */
const FURNITURE = 250;
const PEOPLE = { low: [60, 3], mid: [100, 6], high: [150, 10] } as const;
const MOST = 64;
/** Spots looked over for room in one second: all of them at once would cost a weak phone a frame or more. */
const CHECKS = 4;
/** Half of the room a spot needs, along its street and across, and how far the nearest tree has to be. */
const ROOM = { choyxona: [1.4, 1.2, 1.8], tandir: [1.4, 1.2, 1.8], toy: [3, 2.2, 4] } as const;
/** What the passers-by keep to beside a road with traffic, past its kerb (game/src/life/walkers.ts). */
const PAVEMENT = 2.3;

const number = (id: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/** A point of the spot: `side` to the right of who looks at the street, `ahead` towards it. */
export const at = (s: Spot, side: number, ahead: number): [number, number] => [
  s.x + side * Math.cos(s.yaw) + ahead * Math.sin(s.yaw),
  s.z - side * Math.sin(s.yaw) + ahead * Math.cos(s.yaw),
];

/** What the street would have, before anybody has looked whether there is room for it. */
export function spotOf({ id, width, line }: Road): Spot | undefined {
  const h = number(id);
  const rnd = random(h);
  const what = rnd();
  if (what >= 0.76) return;
  const kind = what < 0.45 ? 'choyxona' : what < 0.7 ? 'tandir' : 'toy';
  const lengths: number[] = [];
  for (let i = 0; i + 3 < line.length; i += 2)
    lengths.push(Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]));
  const length = lengths.reduce((a, b) => a + b, 0);
  if (length < 40) return;
  const side = rnd() < 0.5 ? 1 : -1;
  let d = length * (0.3 + 0.4 * rnd());
  let k = 0;
  while (d > lengths[k]) d -= lengths[k++];
  const [dx, dz] = [(line[2 * k + 2] - line[2 * k]) / lengths[k], (line[2 * k + 3] - line[2 * k + 1]) / lengths[k]];
  // Behind the pavement, on one side.
  const off = side * (width / 2 + 3.3 + ROOM[kind][1]);
  return {
    id: h,
    kind,
    x: line[2 * k] + dx * d - dz * off,
    z: line[2 * k + 1] + dz * d + dx * off,
    yaw: Math.atan2(side * dz, -side * dx),
  };
}

function within(x: number, z: number, ring: number[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    if (
      ring[i + 1] > z !== ring[j + 1] > z &&
      x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]
    )
      inside = !inside;
  return inside;
}

function onRoad(x: number, z: number, { line, width, lanes }: Road) {
  const beside = lanes?.[0] || lanes?.[1] ? PAVEMENT : 0.4;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ex, ez] = [line[i + 2] - line[i], line[i + 3] - line[i + 1]];
    const t = Math.min(1, Math.max(0, ((x - line[i]) * ex + (z - line[i + 1]) * ez) / (ex * ex + ez * ez || 1)));
    if (Math.hypot(x - line[i] - ex * t, z - line[i + 1] - ez * t) < width / 2 + beside) return true;
  }
  return false;
}

const bounds = new WeakMap<number[], [number, number, number, number]>();

/** Whether a line of x, z pairs may come within r of a place, by the box round it, worked out once. */
function close(line: number[], x: number, z: number, r: number) {
  let b = bounds.get(line);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < line.length; i += 2)
      b = [Math.min(b[0], line[i]), Math.min(b[1], line[i + 1]), Math.max(b[2], line[i]), Math.max(b[3], line[i + 1])];
    bounds.set(line, b);
  }
  return x > b[0] - r && z > b[1] - r && x < b[2] + r && z < b[3] + r;
}

/** Whether nothing stands or runs where the spot would be. */
export function clear(s: Spot, around: Around) {
  const { trunks } = around;
  const [along, across, tree] = ROOM[s.kind];
  const reach = Math.hypot(along, across);
  const outlines = around.outlines.filter((ring) => close(ring, s.x, s.z, reach));
  const roads = around.roads.filter((r) => close(r.line, s.x, s.z, reach + r.width / 2 + PAVEMENT));
  for (let i = 0; i < trunks.length; i += 2) if (Math.hypot(trunks[i] - s.x, trunks[i + 1] - s.z) < tree) return false;
  // Looked over every metre and a half or so: a wall may not slip between.
  const across_ = (half: number) => Array.from({ length: 5 }, (_, i) => (half * (i - 2)) / 2);
  return across_(along).every((side) =>
    across_(across).every((ahead) => {
      const [x, z] = at(s, side, ahead);
      return !outlines.some((ring) => within(x, z, ring)) && !roads.some((r) => onRoad(x, z, r));
    }),
  );
}

export const open = (kind: Spot['kind'], hour: number) =>
  kind === 'choyxona'
    ? hour >= 7 && hour < 22
    : kind === 'toy'
      ? hour >= 17 && hour < 22
      : (hour >= 6 && hour < 11) || (hour >= 16 && hour < 19);

/** Who is at the spot: where each stands (the feet), which way they look, and what they do. */
export function company(s: Spot, winter = false) {
  const rnd = random(s.id + 1);
  const place = (
    side: number,
    ahead: number,
    yaw: number,
    action: 'sit' | 'talk' | 'door' | 'dance',
    kind: Kind,
    /** Who can be spoken to (talk.ts). */
    role?: Role,
  ) => {
    const [x, z] = at(s, side, ahead);
    return { x, z, yaw: s.yaw + yaw, action, kind, role };
  };
  // The baker faces the tandoor, their back to the street.
  const keeper: Kind = winter ? 'man-winter' : 'man-doppi';
  if (s.kind === 'tandir') return [place(0, 0.95, Math.PI, 'door', keeper, 'baker')];
  const man = (): Kind => {
    const r = rnd();
    return r < 0.5 ? 'elder-man' : winter ? 'man-winter' : r < 0.8 ? 'man-doppi' : 'man';
  };
  if (s.kind === 'toy') {
    const woman = (): Kind => (winter ? 'woman-winter' : rnd() < 0.7 ? 'woman-atlas' : 'elder-woman');
    return [
      // Two dance in the middle, facing each other.
      place(-0.7, 0.6, Math.PI / 2, 'dance', winter ? 'woman-winter' : 'woman-atlas'),
      place(0.7, 0.6, -Math.PI / 2, 'dance', keeper),
      // The elders look on from the table behind, the young stand round.
      place(-1.5, -1.0, 0, 'sit', 'elder-man'),
      place(-0.6, -1.0, 0, 'sit', man()),
      place(0.6, -1.0, 0, 'sit', 'elder-woman'),
      place(1.5, -1.0, 0, 'sit', woman()),
      place(-2.5, 0.5, Math.PI / 2, 'talk', man(), 'guest'),
      place(2.5, 0.3, -Math.PI / 2, 'talk', woman()),
      place(2.4, 1.3, -Math.PI * 0.65, 'talk', woman()),
      place(-2.4, 1.3, Math.PI * 0.65, 'talk', man()),
    ];
  }
  // On the two benches: the hips of who sits are 0.33 m behind their feet, over the middle of the bench.
  const seats = [
    place(-0.4, -0.45, 0, 'sit', man()),
    place(0.4, 0.45, Math.PI, 'sit', man()),
    place(0.4, -0.45, 0, 'sit', man()),
    place(-0.4, 0.45, Math.PI, 'sit', man()),
  ].slice(0, 2 + Math.floor(rnd() * 3));
  // The keeper of the place stands at the end of the table and talks.
  return [...seats, place(1.25, 0, -Math.PI / 2, 'talk', keeper, 'keeper')];
}

/** A part of the furniture, in one colour. */
function part(g: THREE.BufferGeometry, colour: number, x: number, y: number, z: number) {
  g.translate(x, y, z);
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => c.toArray()).flat(), 3));
  return g.index ? g.toNonIndexed() : g;
}
const WOOD = 0x7a5230;
const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour = WOOD) =>
  part(new THREE.BoxGeometry(w, h, d), colour, x, y, z);
const disc = (r: number, h: number, x: number, y: number, z: number, colour: number) =>
  part(new THREE.CylinderGeometry(r, r, h, 10), colour, x, y, z);
const BREAD = 0xd9a05b;

/** Table, two benches, a teapot, bowls and flat bread. */
const choyxona = () =>
  mergeGeometries([
    box(1.6, 0.06, 0.6, 0, 0.7, 0),
    ...[-0.72, 0.72].flatMap((x) => [-0.22, 0.22].map((z) => box(0.07, 0.68, 0.07, x, 0.34, z))),
    ...[-0.78, 0.78].flatMap((z) => [
      box(1.6, 0.06, 0.32, 0, 0.42, z),
      ...[-0.7, 0.7].map((x) => box(0.08, 0.4, 0.26, x, 0.2, z)),
    ]),
    part(new THREE.SphereGeometry(0.1, 10, 8), 0x1f3c88, 0, 0.82, 0),
    disc(0.05, 0.03, 0, 0.93, 0, 0xf2f2ee),
    box(0.14, 0.03, 0.03, 0.13, 0.84, 0, 0x1f3c88),
    ...[-0.35, 0.35].flatMap((x) => [-0.17, 0.17].map((z) => disc(0.055, 0.05, x, 0.755, z, 0xf2f2ee))),
    ...[-0.62, 0.62].map((x) => disc(0.15, 0.035, x, 0.748, 0, BREAD)),
  ])!;

/** The clay oven with its mouth on top, and a tray of fresh bread beside it. */
const tandir = () =>
  mergeGeometries([
    box(1.3, 0.25, 1.3, 0, 0.125, 0, 0x8d5a44),
    part(
      new THREE.LatheGeometry(
        [
          [0.56, 0],
          [0.54, 0.3],
          [0.42, 0.58],
          [0.24, 0.72],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        14,
      ),
      0xb98b63,
      0,
      0.25,
      0,
    ),
    disc(0.23, 0.04, 0, 0.95, 0, 0x2a1a12),
    box(0.55, 0.05, 0.7, -1, 0.72, 0.15),
    ...[-0.22, 0.22].flatMap((x) => [-0.28, 0.28].map((z) => box(0.05, 0.7, 0.05, -1 + x, 0.35, 0.15 + z))),
    ...[-0.14, 0.14].flatMap((x) => [-0.2, 0.08, 0.34].map((z) => disc(0.13, 0.035, -1 + x, 0.765, z, BREAD))),
  ])!;

/** A long table under a white cloth with a bench behind, and strings of little flags on four poles. */
const toy = () =>
  mergeGeometries([
    box(4, 0.06, 0.6, 0, 0.72, -0.45, 0xf2f2ee),
    ...[-1.9, 1.9].flatMap((x) => [-0.67, -0.23].map((z) => box(0.07, 0.7, 0.07, x, 0.35, z))),
    box(4, 0.06, 0.32, 0, 0.42, -1.22),
    ...[-1.9, 0, 1.9].map((x) => box(0.08, 0.4, 0.26, x, 0.2, -1.22)),
    ...[-1.5, -0.5, 0.5, 1.5].flatMap((x) => [
      disc(0.15, 0.035, x, 0.768, -0.45, BREAD),
      disc(0.055, 0.05, x + 0.45, 0.775, -0.38, 0x1f3c88),
    ]),
    ...[-2.9, 2.9].flatMap((x) => [-2.1, 2.1].map((z) => box(0.08, 2.8, 0.08, x, 1.4, z))),
    ...[-2.1, 2.1].flatMap((z) =>
      Array.from({ length: 19 }, (_, i) =>
        box(0.16, 0.22, 0.02, -2.7 + i * 0.3, 2.62, z, [0xc62f3c, 0xe0a12a, 0x1f8a5b, 0x2a55a8][i % 4]),
      ),
    ),
  ])!;

export interface Options {
  tier: keyof typeof PEOPLE;
  /** The time in ms, and the city's hour of the day; by the clock of Tashkent when not given. */
  now?: () => number;
  hour?: () => number;
  winter?: boolean;
}
export interface Land {
  version: number;
  around(): Around;
  floor(x: number, z: number): number;
}

export function startMahalla(
  scene: THREE.Scene,
  crowd: Pick<Crowd, 'add' | 'remove'>,
  land: Land,
  camera: THREE.Camera,
  { tier, now = Date.now, hour = () => tashkentHour(now()), winter = false }: Options,
) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const meshes = { choyxona: choyxona(), tandir: tandir(), toy: toy() };
  const furniture = Object.fromEntries(
    Object.entries(meshes).map(([kind, geometry]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, MOST);
      mesh.count = 0;
      mesh.castShadow = tier !== 'low';
      mesh.receiveShadow = tier !== 'low';
      // The instances are far apart: the box around the first ones must not hide the rest.
      mesh.frustumCulled = false;
      scene.add(mesh);
      return [kind, mesh];
    }),
  ) as unknown as Record<Spot['kind'], THREE.InstancedMesh>;

  let built = -1;
  let spots: Spot[] = [];
  let ground: Around | undefined;
  /** Whether there is room, by spot, and as of which tiles: the old answer stands until it is its turn again. */
  const room = new Map<number, { ok: boolean; of: number }>();
  let near: Spot[] = [];
  const there = new Map<number, Person[]>();
  let due = 0;
  /** By spot within reach: whether it has its company, as the hour had it when nobody could have seen it change. */
  let kept = new Map<number, boolean>();
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const S = new THREE.Vector3(1, 1, 1);

  function choose() {
    if (land.version !== built) {
      built = land.version;
      ground = land.around();
      spots = ground.homes.flatMap((road) => spotOf(road) ?? []);
    }
    const { x, z } = camera.position;
    const away = (s: Spot) => Math.hypot(s.x - x, s.z - z);
    let checks = CHECKS;
    near = spots
      .filter((s) => away(s) <= FURNITURE)
      // The nearest are asked first.
      .sort((a, b) => away(a) - away(b))
      .filter((s) => {
        let answer = room.get(s.id);
        if (answer?.of !== built && checks > 0) {
          checks--;
          room.set(s.id, (answer = { ok: clear(s, ground!), of: built }));
        }
        return answer?.ok;
      })
      .slice(0, MOST);
    for (const [kind, mesh] of Object.entries(furniture)) {
      let n = 0;
      for (const s of near)
        if (s.kind === kind)
          mesh.setMatrixAt(
            n++,
            M.compose(new THREE.Vector3(s.x, land.floor(s.x, s.z), s.z), Q.setFromAxisAngle(UP, s.yaw), S),
          );
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    const [radius, most] = PEOPLE[tier];
    const h = hour();
    // As the passers-by: a table fills and empties by the hour only where nobody sees it happen. One that has just come
    // within reach has what the hour says.
    const hidden = unseen(camera, radius * 0.75);
    const reach = near.filter((s) => away(s) < radius);
    kept = new Map(
      reach.map((s) => {
        const due = open(s.kind, h);
        const is = kept.get(s.id);
        return [s.id, is === undefined || (is !== due && hidden(s.x, land.floor(s.x, s.z), s.z)) ? due : is];
      }),
    );
    const busy = new Map(
      reach
        .filter((s) => kept.get(s.id))
        .slice(0, most)
        .map((s) => [s.id, s]),
    );
    for (const [id, people] of there)
      if (!busy.has(id)) {
        for (const p of people) crowd.remove(p);
        there.delete(id);
      }
    for (const [id, s] of busy) {
      if (there.has(id)) continue;
      there.set(
        id,
        company(s, winter).map((c, i) =>
          crowd.add(lookFor(id + i, c.kind, winter), {
            position: new THREE.Vector3(c.x, land.floor(c.x, c.z), c.z),
            yaw: c.yaw,
            // Reaching into the oven is done once, again and again; the others last.
            action: c.action === 'door' ? undefined : c.action,
          }),
        ),
      );
    }
  }

  let baked = 0;
  return {
    update(dt: number) {
      due -= dt;
      if (due <= 0) {
        due = 1;
        choose();
      }
      if ((baked -= dt) > 0) return;
      baked = 4;
      for (const s of near)
        if (s.kind === 'tandir')
          // One who is being spoken to has turned from the oven.
          for (const p of there.get(s.id) ?? []) if (p.action !== 'talk') p.action = 'door';
    },
    /** Who can be spoken to among those that are here. */
    speakers(): Speaker[] {
      return near.flatMap((s) => {
        const people = there.get(s.id);
        if (!people) return [];
        return company(s, winter).flatMap(({ role }, i) => (role ? [{ role, person: people[i] }] : []));
      });
    },
    /** The furniture round a place, for who walks into it. */
    boxes(solid: (b: Box) => void, x: number, z: number) {
      for (const s of near) {
        if (Math.abs(s.x - x) > 5 || Math.abs(s.z - z) > 5) continue;
        const { yaw } = s;
        if (s.kind === 'choyxona') solid({ x: s.x, z: s.z, yaw, halfWidth: 0.85, halfLength: 0.95 });
        else if (s.kind === 'toy') {
          // The table and its bench; one may walk in among the dancers.
          const [tx, tz] = at(s, 0, -0.77);
          solid({ x: tx, z: tz, yaw, halfWidth: 2, halfLength: 0.62 });
        } else {
          solid({ x: s.x, z: s.z, yaw, halfWidth: 0.65, halfLength: 0.65 });
          // The tray of bread beside the oven.
          const [tx, tz] = at(s, -1, 0.15);
          solid({ x: tx, z: tz, yaw, halfWidth: 0.28, halfLength: 0.35 });
        }
      }
    },
  };
}
