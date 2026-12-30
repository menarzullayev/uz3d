// What lives round the car in the first scene (src/scene) besides its hero: pigeons that rise beside the road and come
// back, leaves that fall from the tree, dust in the low sun. `fx` has it all as `life`. Whatever a bird does follows from
// the seconds since the scene began, so that every visit opens alike.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Kind } from '../engine/particles.ts';
import { PLACES, type PlaceName } from '../scene/places.ts';
import { type Animal, animal } from './animals.ts';
import type { Crowd, Person } from './crowd.ts';
import { giveWay, type Mover } from './dodge.ts';
import { lookFor, random } from './looks.ts';
import { along, type Track } from './rig.ts';

/** In the car's axes, metres: x to its left, y up, z ahead. */
interface Around {
  /** The way of the flock from the ground and back to it, by seconds from the first wing beat. */
  flight: Track;
  /** The crown of a tree that sheds its leaves: its middle and how far it reaches. */
  crown: { x: number; y: number; z: number; r: number };
  /** The pavement beside the car: how far to its left it runs along it. */
  pavement: number;
}
// shortcut: the tower only; the squares of the other two have pigeons of their own (animals.ts). Each gets its way through
// the air when its turn comes.
export const AROUND: Partial<Record<PlaceName, Around>> = {
  tower: {
    // From the verge behind the car, over the road before the tower, round behind the camera and home past the tree.
    flight: [
      [0, [-9.4, 0, 11.5]],
      [1.6, [-6.5, 4.2, 17]],
      [4, [3, 9.5, 27]],
      [6.6, [17, 13, 30]],
      [9, [27, 14, 14]],
      [11.6, [18, 13, -14]],
      [14, [0, 11, -20]],
      [16.8, [-20, 10, -3]],
      [19, [-17.5, 5, 9.5]],
      [21, [-9.4, 0, 11.5]],
    ],
    crown: { x: -9.9, y: 6.5, z: 3.6, r: 3.6 },
    pavement: -8.4,
  },
};
/** Seconds: the first look at the picture, a round in the air, a while on the ground; then they rise again. */
export const [FIRST, ROUND, PECK] = [2.4, 21, 14];
const BIRDS = { low: 8, mid: 12, high: 16 };
/** Who passes by behind the car: metres ahead of it at the start, m/s (below 0: towards the camera), to the side. A pair
 * comes into the picture first. All are grown-ups. */
export const PASSING = [
  { from: -7, speed: 1.25, aside: 0.3, kind: 'woman-atlas', seed: 12 },
  { from: -7, speed: 1.25, aside: -0.4, kind: 'man-doppi', seed: 9 },
  { from: 27, speed: -1.4, aside: 0.1, kind: 'man', seed: 23 },
  { from: 44, speed: -1.1, aside: -0.3, kind: 'woman', seed: 31 },
] as const;
/** Metres ahead of the car between which they walk: behind the camera's back, and where one is a few pixels tall. */
const [HERE, THERE] = [-20, 100];
/** Metres from the car within which the streets are fuller. */
const STREETS = 170;
/** Metres from the car at which the scene is over for good. */
const GONE = 150;

/** Bird number `n`, `t` seconds after the flock rose; before and after that it is on the ground. */
export function bird(n: number, t: number, flight: Track) {
  const rnd = random(n * 31 + 7);
  const [a, r, high] = [rnd() * 7, 0.5 + 2.2 * Math.sqrt(rnd()), rnd() * 2 - 1];
  // They do not rise as one, and catch up in the air.
  const late = rnd() * 0.9;
  const last = flight[flight.length - 1][0];
  const at = (s: number) => {
    const [x, y, z] = along(flight, (s - late) * (last / (last - 0.9)));
    const free = Math.min(1, y / 3);
    return new THREE.Vector3(
      x + Math.sin(a) * r * (1 + 0.5 * free) + Math.sin(s * 0.9 + n) * 0.8 * free,
      Math.max(0, y + (high * 1.3 + Math.sin(s * 1.3 + n * 2) * 0.4) * free),
      z + Math.cos(a) * r * (1 + 0.5 * free),
    );
  };
  const here = at(t);
  const way = at(t + 0.1).sub(here);
  return { at: here, flies: t > late && here.y > 0.01, yaw: Math.atan2(way.x, way.z), climbs: way.y > -0.02, rest: a };
}

export function startCompany(
  ctx: Ctx,
  crowd: Crowd,
  { winter = false, movers }: { winter?: boolean; movers?: (dt: number) => Mover[] } = {},
) {
  const scene = ctx.use('scene');
  const { tier } = ctx.stage.quality;
  const player = ctx.use('player');
  const around = scene.place && AROUND[scene.place];
  const birds: Animal[] = [];
  // Where the scene is; the car drives off from there.
  const car = scene.place ? PLACES[scene.place].car : { x: 0, z: 0, yaw: 0 };
  const [sin, cos] = [Math.sin(car.yaw), Math.cos(car.yaw)];
  /** The streets that the first picture shows: their pavements have twice the people. */
  const lively = (x: number, z: number) =>
    Math.hypot(x - car.x, z - car.z) < STREETS && (ctx.find('fx')?.on('life') ?? false);
  if (!around) return { birds, lively, end() {}, update() {} };
  const place = (x: number, z: number) => [car.x + x * cos + z * sin, car.z + z * cos - x * sin] as const;
  const flock = Array.from({ length: BIRDS[tier] }, (_, n) =>
    animal({ key: `scene ${n}`, kind: 'pigeon', x: 0, z: 0, dx: 0, dz: 1 }),
  );
  const passing = PASSING.slice(0, tier === 'low' ? 2 : undefined);
  let walking: Person[] = [];
  const { calm = false } = ctx.find('fx') ?? {};
  const particles = calm ? undefined : ctx.find('particles');
  const leaf = (colour: number, end: number): Kind | undefined =>
    particles?.kind({
      look: 'petal',
      life: [6, 9],
      size: [0.075, 0.075],
      colour,
      end,
      alpha: 1,
      drag: 1.6,
      weight: 1.5,
    });
  const leaves = [leaf(0xc59a35, 0x9a6a2a), leaf(0x7f8c3c, 0x8a7a34)];
  // Too small to be seen on a phone, and a draw call more.
  const dust =
    tier === 'low'
      ? undefined
      : particles?.kind({ look: 'glow', life: [4, 7], size: [0.006, 0.011], colour: 0xffc27a, alpha: 0.8, shine: 1.6 });
  const spot = new THREE.Vector3();
  let all = 0;
  let rose = -FIRST;
  let boarded = false;
  let over = false;
  const some = () => Math.random() * 2 - 1;

  function end() {
    birds.length = 0;
    for (const p of walking) crowd.remove(p);
    walking = [];
  }

  return {
    birds,
    lively,
    end,
    update(dt: number) {
      // The picture that the scene begins as shows the first moment.
      if (scene.phase === 'still') dt = 0;
      over ||= scene.phase === 'driving' && Math.hypot(player.position.x - car.x, player.position.z - car.z) > GONE;
      if (over || !ctx.find('fx')?.on('life')) {
        return end();
      }
      const { camera, day } = ctx.stage;
      const height = (x: number, z: number) => ctx.find('ground')?.(x, z) ?? player.position.y;
      if (!walking.length) walking = passing.map(({ kind, seed }) => crowd.add(lookFor(seed, kind, winter)));
      all += dt;
      // Cars and players on foot are given way to as everywhere.
      const about = movers?.(dt) ?? [];
      for (const [i, { from, speed, aside }] of passing.entries()) {
        const p = walking[i];
        const ahead = HERE + THREE.MathUtils.euclideanModulo(from + speed * all - HERE, THERE - HERE);
        const [wayX, wayZ] = place(around.pavement + aside, ahead);
        const [x, z] = about.length ? giveWay(p.position, { x: wayX, z: wayZ }, about, dt) : [wayX, wayZ];
        p.position.set(x, height(x, z), z);
        p.yaw = car.yaw + (speed < 0 ? Math.PI : 0);
        p.speed = Math.abs(speed);
      }
      rose += dt;
      if (rose > ROUND + PECK) rose = 0;
      if (scene.phase === 'boarding' && !boarded) {
        boarded = true;
        // The door is opened: whoever is on the ground is up at once.
        if (rose < 0 || rose > ROUND) rose = 0;
      }
      birds.length = 0;
      for (const [n, one] of flock.entries()) {
        const { at, flies, yaw, climbs, rest } = bird(n, rose, around.flight);
        [one.x, one.z] = place(at.x, at.z);
        one.up = at.y;
        one.state = flies ? 'fly' : 'rest';
        one.left = 3 + Math.sin(rose * 0.7 + rest) * 2;
        // It glides down, and beats its wings on the way up and along.
        one.yaw = car.yaw + (flies ? yaw : rest);
        one.phase = climbs ? one.phase + 24 * dt : Math.PI / 5;
        birds.push(one);
      }
      if (scene.phase === 'driving') return;
      const { crown } = around;
      const a = Math.random() * 7;
      const r = crown.r * Math.sqrt(Math.random());
      const [x, z] = place(crown.x + Math.sin(a) * r, crown.z + Math.cos(a) * r);
      const y = height(x, z) + crown.y + some();
      leaves[Math.random() < 0.6 ? 0 : 1]?.emit(x, y, z, 0.6 * cos, 0, -0.6 * sin, 0.7, 5 * dt);
      // Only while the sun is low enough to shine through it.
      if (!dust || day.hour < 6 || day.hour > 19.5) return;
      spot.set(some() * 3.4, some() * 1.6, -2 - Math.random() * 5).applyMatrix4(camera.matrixWorld);
      dust.emit(spot.x, spot.y, spot.z, 0, 0.02, 0, 0.12, 30 * dt);
    },
  };
}
