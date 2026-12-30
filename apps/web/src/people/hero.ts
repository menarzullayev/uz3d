// The hero of the first scene (src/scene): leans on their car beside the driver's door with a phone in the hand, looks up
// now and then, and gets in when the visit begins. Seen from nearer than anybody else in the city, so each frame of it is
// posed here and not taken from a clip.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Phase } from '../scene/index.ts';
import type {} from '../vehicles/drive.ts';
import type {} from '../vehicles/index.ts';
import type { Crowd, Model, Person } from './crowd.ts';
import type { Look } from './looks.ts';
import { along, createRig, joints, type Pose, placed, type Rig, type Track } from './rig.ts';

/** The driver's door as it is now, in the car's own axes: x to its left, y up, z ahead, from its middle on the ground. */
export interface Door {
  hinge: { x: number; z: number };
  /** The handle outside, which goes with it. */
  handle: { x: number; y: number; z: number };
}
/** The cars' own word on it, in the world (vehicles/boarding.ts). */
interface CarDoor {
  hinge(out: THREE.Vector3): THREE.Vector3;
  handle(out: THREE.Vector3): THREE.Vector3;
}
declare module '../engine/feature.ts' {
  interface Events {
    /** The hero of the first scene stands by the car. */
    'hero:ready': undefined;
  }
}

/** A newcomer has chosen no clothes yet: a brown jacket and jeans, whatever their number. The first picture shows them. */
export const NEWCOMER: Look = {
  body: 'm',
  layers: [],
  colours: { skin: 0xe6b48c, hair: 0x241a15, top: 0x8a5636, bottom: 0x33466a, shoes: 0x4a3326 },
  outfit: '',
  hair: '_b',
  scale: 1,
};
/** Height of the hips over the ground of the body the poses are written for; another body's are as much smaller. */
const LEG = 0.897;
/** Seconds of boarding: the door opens, the hero sits down, the door shuts. */
const [OPENS, OPEN, SHUTS, SHUT] = [0.2, 0.9, 1.7, 2.1];
const WIDE = 1.13;

/** A door like most, for cars that do not say: the time is that of boarding. */
export function doorAt(car: { width: number; length: number }, t: number): Door {
  const { smoothstep } = THREE.MathUtils;
  const open = WIDE * (smoothstep(t, OPENS, OPEN) - smoothstep(t, SHUTS, SHUT));
  const hinge = { x: car.width / 2, z: 0.17 * car.length };
  const [back, y] = [0.9, 0.93];
  return { hinge, handle: { x: hinge.x + back * Math.sin(open), y, z: hinge.z - back * Math.cos(open) } };
}
/** From the hinge to the handle, and where the edge behind it is while the door is shut, m ahead of the car's middle. */
function measure({ hinge, handle }: Door) {
  const back = Math.hypot(handle.x - hinge.x, handle.z - hinge.z);
  return { back, edge: hinge.z - back - 0.17 };
}
/** Where the hero leans: behind the door's edge, so that it opens past them. */
export const besideDoor = (car: { width: number }, door: Door) => ({
  x: car.width / 2 + 0.13,
  z: measure(door).edge - 0.3,
});
/** A point by the door: at this part of the way from the hinge to the handle, `off` its outer side. */
function onDoor({ hinge, handle }: Door, part: number, off: number, y: number) {
  const { back } = measure({ hinge, handle });
  // A handle on the hinge itself is no door: the hand goes to it, and nothing is divided by nothing.
  const [x, z] = back > 0.01 ? [(handle.x - hinge.x) / back, (handle.z - hinge.z) / back] : [0, -1];
  return [hinge.x + x * back * part - z * off, y, hinge.z + z * back * part + x * off];
}

/** Where the hero looks and how far the phone is down, in turn; then again from the start. */
const EACH = 17;
const GAZE: Track = [
  [0, [6, 26, 0]],
  [3.2, [2, 28, 0]],
  [4.1, [-58, 0, 0.6]],
  [6.6, [-66, -5, 0.8]],
  [7.6, [30, 4, 1]],
  [9.4, [44, 2, 1]],
  [10.4, [8, 24, 0.1]],
  [14, [3, 28, 0]],
  [EACH, [6, 26, 0]],
];

/** Leaning on the car, `t` seconds in: seen from the ground under the hips, the car behind. */
export function leaning(t: number): Pose {
  const [look, nod, low] = along(GAZE, t % EACH);
  const breath = Math.sin(t * 1.7);
  // The weight goes over to the other hip and back, never quite in step with the rest.
  const sway = Math.sin(t * 0.41) * 0.6 + Math.sin(t * 0.23) * 0.4;
  const thumb = low < 0.3 ? Math.max(0, Math.sin(t * 5.3)) * Math.max(0, Math.sin(t * 0.9)) : 0;
  return {
    hips: [sway * 0.012, 0.81 + breath * 0.002, 0],
    // The shoulders go a part of the way with the head.
    body: [look * 0.12, -8, 6 + breath * 0.9 + nod * 0.12, look * 0.22],
    head: [look * 0.72, nod],
    handL: [0.1 + low * 0.05 + sway * 0.012, 1.1 - low * 0.12 + breath * 0.004, 0.3 - low * 0.03],
    gripL: [78 - thumb * 4, 14 + thumb * 5, 0.55],
    // In the pocket: the hand is inside of the leg.
    handR: [-0.175 + sway * 0.012, 0.89, 0.045],
    gripR: [-10, -12, 0.75],
    footL: [0.03, 0.072, 0.25],
    toeL: [10, 0, 0.1],
    footR: [0.1, 0.1, 0.35],
    toeR: [-6, 26, 0.1],
  };
}

const LEFT_HAND = 10;

/** The way into the car, seen from its middle: `from` is the pose it begins with. */
export function boarding(from: Pose, t: number, door: Door, car: { width: number }, tall = 1): Pose {
  const side = car.width / 2;
  const { edge } = measure(door);
  const seat = [0.37, 0.5, edge + 0.33];
  const [ground, inside, sill, high] = [0.072 * tall, 0.24, 0.42, 0.86 * tall];
  /** Where a hand holds the door: outside by its handle, inside by its rest. */
  const handle = onDoor(door, 1, 0.05, door.handle.y);
  // From there round the edge to the inside: an arm does not go through the glass.
  const [round, within] = [
    onDoor(door, 1.24, 0.02, door.handle.y + 0.04),
    onDoor(door, 1.02, -0.13, door.handle.y + 0.1),
  ];
  const rest = onDoor(door, 0.55, -0.26, door.handle.y - 0.07);
  const keys: Record<keyof Pose, Track> = {
    hips: [
      [0, from.hips],
      [0.42, [side + 0.33, high, edge - 0.28]],
      [0.8, [side + 0.36, high - 0.04, edge + 0.08]],
      [1.1, [side + 0.1, 0.79 * tall, seat[2]]],
      [1.35, [side - 0.24, 0.64, seat[2]]],
      [1.6, seat],
    ],
    body: [
      [0, from.body],
      [0.4, [80, 4, 10, -24]],
      [0.8, [36, 5, 12, -6]],
      [1.1, [10, 16, 26, 0]],
      [1.35, [4, 16, 34, 0]],
      [1.7, [2, -4, 10, 8]],
      [2.1, [0, -10, 4, 0]],
    ],
    head: [
      [0, from.head],
      [0.25, [-44, 14]],
      [0.8, [-16, 14]],
      [1.2, [0, 16]],
      [1.7, [14, 6]],
      [2.1, [0, 2]],
    ],
    handR: [
      [0, from.handR],
      [OPENS, handle],
      [0.48, handle],
      [0.6, round],
      [0.76, within],
      [1.02, [side + 0.06, 1.06, seat[2] + 0.34]],
      [1.4, [0.26, 0.95, seat[2] + 0.36]],
    ],
    gripR: [
      [0, from.gripR],
      [OPENS, [10, 10, 0.5]],
      [0.48, [10, 10, 0.5]],
      [0.95, [0, 0, 0.5]],
    ],
    handL: [
      [0, from.handL],
      [0.3, [side + 0.4, 0.88 * tall, edge - 0.44]],
      [0.45, [side + 0.46, 0.88 * tall, edge - 0.36]],
      [0.9, [side + 0.62, 0.95 * tall, seat[2] + 0.16]],
      [1.3, [side + 0.12, 0.95, seat[2] + 0.3]],
      [SHUTS, rest],
      [SHUT - 0.02, rest],
      [2.2, [0.46, 0.95, seat[2] + 0.38]],
    ],
    gripL: [
      [0, from.gripL],
      [0.3, [10, 0, 0.3]],
      [1.3, [0, 0, 0.5]],
      [1.6, [0, 0, 0]],
    ],
    footR: [
      [0, from.footR],
      [0.05, from.footR],
      [0.22, [side + 0.52, 0.17, edge - 0.18]],
      [0.4, [side + 0.4, ground, edge + 0.06]],
      [0.78, [side + 0.4, ground, edge + 0.06]],
      [0.98, [side + 0.08, sill, edge + 0.36]],
      [1.22, [0.28, inside, seat[2] + 0.46]],
    ],
    toeR: [
      [0, from.toeR],
      [0.4, [44, 0, 0.1]],
      [0.78, [40, 8, 0.1]],
      [1.22, [0, 0, 0.1]],
    ],
    footL: [
      [0, from.footL],
      [0.42, from.footL],
      [0.58, [side + 0.5, 0.16, edge + 0.06]],
      [0.74, [side + 0.34, ground, edge + 0.2]],
      [1.36, [side + 0.34, ground, edge + 0.2]],
      [1.54, [side + 0.1, sill, seat[2] + 0.36]],
      [1.76, [0.48, inside, seat[2] + 0.46]],
    ],
    toeL: [
      [0, from.toeL],
      [0.42, from.toeL],
      [0.74, [14, 0, 0.1]],
      [1.36, [10, 20, 0.2]],
      [1.76, [0, 0, 0.1]],
    ],
  };
  return Object.fromEntries(Object.entries(keys).map(([name, track]) => [name, along(track, t)])) as Pose;
}

/** The pose for a body with legs `tall` times as long: only what is counted from the ground it stands on. */
export function sized(p: Pose, tall: number): Pose {
  const out = { ...p };
  for (const name of ['hips', 'handL', 'handR', 'footL', 'footR'] as const) out[name] = p[name].map((v) => v * tall);
  return out;
}

/** A phone in the left hand, which is stretched out along x in the bind pose, its palm down. */
export function withPhone(model: Model, rigs: Record<'m' | 'f', Rig>): Model {
  const geometries = new Map(model.geometries);
  for (const body of ['m', 'f'] as const) {
    const like = geometries.get(`${body}_telefon_0`);
    if (!like) continue;
    const box = new THREE.BoxGeometry(0.152, 0.01, 0.075);
    const n = box.getAttribute('position').count;
    const out = new THREE.BufferGeometry().setIndex(box.getIndex());
    const hand = rigs[body].head[LEFT_HAND];
    box.rotateY(0.35).translate(hand.x + 0.135, hand.y - 0.03, hand.z + 0.012);
    for (const [name, { array, itemSize, normalized }] of Object.entries(like.attributes)) {
      const List = array.constructor as new (length: number) => THREE.TypedArray;
      const own = new THREE.BufferAttribute(new List(n * itemSize), itemSize, normalized);
      const from = box.getAttribute(name);
      for (let i = 0; i < n; i++) {
        // The side away from the palm is the screen.
        const screen = Math.floor(i / 4) === 3;
        if (name === 'position' || name === 'normal') own.setXYZ(i, from.getX(i), from.getY(i), from.getZ(i));
        else if (name === 'tint') own.setXYZW(i, ...((screen ? [0.62, 0.8, 0.95, 0] : [0.1, 0.1, 0.12, 0]) as Four));
        else if (name === 'skinIndex') own.setXYZW(i, LEFT_HAND, 0, 0, 0);
        else if (name === 'skinWeight') own.setXYZW(i, 1, 0, 0, 0);
        else for (let k = 0; k < itemSize; k++) own.setComponent(i, k, like.getAttribute(name).getComponent(0, k));
      }
      out.setAttribute(name, own);
    }
    for (const lod of [0, 1, 2]) geometries.set(`${body}_smartfon_${lod}`, out);
  }
  return { ...model, geometries };
}
type Four = [number, number, number, number];

export function startHero(ctx: Ctx, crowd: Crowd, rigs: Record<'m' | 'f', Rig>, chosen?: Look) {
  const scene = ctx.use('scene');
  const [player, fleet] = [ctx.use('player'), ctx.use('fleet')];
  // As tall as the poses are written: a hand that is to be on the car is on it.
  const look: Look = { ...(chosen ?? NEWCOMER), scale: 1 };
  const rig = rigs[look.body as 'm' | 'f'];
  const tall = rig.head[2].y / LEG;
  const holding: Look = { ...look, layers: [...look.layers.slice(0, 3), { name: 'smartfon', colour: 0 }] };
  let me: Person | undefined;
  let [all, since]: [number, number] = [0, 0];
  let phase: Phase = scene.phase;
  let from: Pose | undefined;

  const wear = (what: Look) => {
    if (me) crowd.remove(me);
    me = crowd.add(what, { hero: true });
  };
  if (['still', 'living', 'asking'].includes(phase)) {
    wear(holding);
    ctx.emit('hero:ready', undefined);
  }

  const spot = new THREE.Vector3();
  /** The door that the cars drew last, if they tell of one. */
  function given(): Door | undefined {
    const door = ctx.find('carDoor' as never) as CarDoor | undefined;
    if (!door) return;
    const [sin, cos] = [Math.sin(player.yaw), Math.cos(player.yaw)];
    const own = ({ x, y, z }: THREE.Vector3) => {
      const [dx, dz] = [x - player.position.x, z - player.position.z];
      return { x: dx * cos - dz * sin, y: y - (me?.position.y ?? player.position.y), z: dx * sin + dz * cos };
    };
    return { hinge: own(door.hinge(spot)), handle: own(door.handle(spot)) };
  }

  function leave() {
    if (me) crowd.remove(me);
    me = undefined;
  }

  return {
    end: leave,
    update(dt: number) {
      if (!me) return;
      if (phase !== scene.phase) [phase, since] = [scene.phase, 0];
      else since += dt;
      // Behind the dark glass, where nobody is drawn; nor beside a car that is driven off without them.
      if (phase === 'flying' || phase === 'driving' || player.onFoot || Math.abs(player.speed) > 1) {
        return leave();
      }
      // The picture that the scene begins as shows the first moment.
      if (phase !== 'still') all += dt;
      const car = fleet.info[player.car];
      const door = given() ?? doorAt(car, phase === 'boarding' ? since : 0);
      const stands = besideDoor(car, door);
      let pose = placed(sized(leaning(all), tall), stands.x, stands.z, 90);
      if (phase === 'boarding') {
        from ??= pose;
        pose = boarding(from, since, door, car, tall);
        // The phone has gone into the pocket.
        if (since > 0.32 && me.look === holding) wear(look);
      }
      const { x, z } = player.position;
      const [sin, cos] = [Math.sin(player.yaw), Math.cos(player.yaw)];
      me.yaw = player.yaw;
      me.position.set(x, ctx.find('ground')?.(x + cos * stands.x, z - sin * stands.x) ?? player.position.y, z);
      me.pose = rig.pose(pose);
    },
  };
}
/** The hero, or what lives round them: whichever fails goes alone and is told of once, the crowd lives on. */
export function partOf(name: string, part: { update(dt: number): void; end(): void }) {
  let failed = false;
  return {
    update(dt: number) {
      if (failed) return;
      try {
        part.update(dt);
      } catch (e) {
        failed = true;
        console.error(`people: the ${name} of the first scene failed and is left out:`, e);
        part.end();
      }
    },
  };
}

/** What a hero of either body needs, read off the people file. */
export const rigsOf = (model: Model) => ({
  m: createRig(joints(model, 'm')),
  f: createRig(joints(model, 'f')),
});
