// Navruz (15-31 March by day, packages/core/src/rules/shows.ts): sumalak stirred in a great qozon, women and children
// round it with a doira, kite flyers beside them, and little flags over Chorsu's rows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Lamp } from '../engine/lamps.ts';
import type { Particles } from '../engine/particles.ts';
import { AISLES, ARC, CENTRE } from './bazaar.ts';
import type { Crowd } from './crowd.ts';
import { type Festive, FRESH, type Soul, startGathering, UNNOTICED } from './festive.ts';
import { type Child, holding, type Kind, lookFor } from './looks.ts';
import { startMusic } from './music.ts';
import { unseen } from './pedestrians.ts';

/** Where the cauldron stands, on the paving south of the pool, in sight of where a new player starts. `yaw`: the way those who come to look see it. */
export const NAVRUZ = { x: 92, z: -134, yaw: 0 };
/** How many of its people are drawn; the first of the list are those without whom there is no sumalak. */
export const SUMALAK = { low: 10, mid: 16, high: 22 };
/** Seconds of one turn of the paddle: the stirring clip's length (pipeline/people/poses.py). */
const TURN = 2;
/** Metres of the paving within which Chorsu's flags are hung. */
const FLAGS = 260;

/** Everybody at the sumalak, the most needed first. `ahead` and `side` are counted from the cauldron. */
export function navruz(winter = false): Soul[] {
  const out: Soul[] = [];
  const add = (
    seed: number,
    kind: Kind | Child,
    ahead: number,
    side: number,
    to: [number, number],
    action?: Soul['action'],
  ) => {
    out.push({ look: lookFor(seed, kind, winter, 'feast'), ahead, side, to, action });
    return out[out.length - 1];
  };
  const pot: [number, number] = [0, 0];
  const woman = (i: number): Kind => (i % 2 ? 'woman-atlas' : 'woman');
  add(501, 'woman-atlas', -0.85, 0, pot, 'stir');
  const drummer = add(502, 'man-doppi', 0.4, 2.1, pot, 'doira');
  drummer.look = holding(drummer.look, 'doira');
  add(503, woman(0), 1.7, 0.7, pot, 'clap');
  add(504, woman(1), 1.7, -0.6, pot, 'talk');
  add(601, 'girl', 1.55, 1.3, pot, 'clap');
  // Kite flyers stand apart and send their kites off to one side, a child with a grown-up beside.
  const flyer = (seed: number, kind: Kind | Child, ahead: number, side: number) =>
    add(seed, kind, ahead, side, [ahead, side + 10], 'kite');
  flyer(602, 'boy', -1, 5);
  add(505, 'man-doppi', -1.7, 5, [-1.7, 15]);
  add(506, woman(2), -0.1, -1.9, pot, 'clap');
  add(603, 'boy', -0.7, -2.2, pot, 'clap');
  flyer(507, 'man', 3, 5.5);
  // Fuller places have more round the fire.
  add(508, woman(3), 1.2, -1.7, pot, 'clap');
  add(509, 'elder-man', -1.7, -1.2, pot);
  flyer(604, 'girl', -4.5, -4);
  add(510, woman(4), -5.2, -4, [-5.2, 6]);
  add(511, woman(5), 2.8, -0.4, pot, 'dance');
  add(512, 'man-doppi', 2.9, 1.6, pot, 'clap');
  add(513, woman(6), 3.4, -2.4, [2.8, -0.4], 'clap');
  add(605, 'girl', 3.3, -1.8, [2.8, -0.4], 'clap');
  add(514, 'elder-woman', 0.2, -2.9, pot);
  add(515, 'man', 2.2, 3.2, pot, 'talk');
  add(516, 'woman', -2.4, 1.8, pot, 'talk');
  add(517, 'man', -2.6, 2.5, [-2.4, 1.8], 'talk');
  return out;
}

/** A part of a thing, in one colour. */
function part(g: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0) {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.translate(x, y, z).deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const colour = Array.from({ length: flat.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat();
  return flat.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
}

const WOOD = 0x7a5230;

/** The hearth with logs under it, the qozon and what boils in it. */
function cauldron() {
  const rim = [
    [0.2, 0],
    [0.46, 0.1],
    [0.58, 0.28],
    [0.62, 0.34],
    [0.57, 0.34],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.44, 0.5, 0.34, 12, 1, true), 0x8d5a44, 0, 0.17),
    part(new THREE.LatheGeometry(rim, 16), 0x23231f, 0, 0.34),
    part(new THREE.CircleGeometry(0.55, 16).rotateX(-Math.PI / 2), 0x8a4b22, 0, 0.62),
    ...[0, 1, 2, 3, 4].map((i) =>
      part(new THREE.BoxGeometry(0.1, 0.09, 0.7).translate(0, 0, 0.55).rotateY(i * 1.257), WOOD, 0, 0.05),
    ),
  ])!;
}

/** The paddle, hung by where the hands hold it: the shaft runs down into the pot. */
const paddle = () =>
  mergeGeometries([
    part(new THREE.CylinderGeometry(0.022, 0.022, 1, 6), 0xa9804f, 0, -0.32),
    part(new THREE.BoxGeometry(0.14, 0.22, 0.035), 0xa9804f, 0, -0.88),
  ])!;

/** The hands of the one who stirs, `t` seconds into the show, in their own frame: the same circle as STIR's keys. */
export function stirring(t: number) {
  const a = (t / TURN) * 2 * Math.PI;
  const x = 0.14 * Math.cos(a);
  const z = Math.sin(a) * (Math.sin(a) > 0 ? 0.12 : 0.08);
  return { hands: [x, 1.05, 0.37 + z] as const, blade: [1.6 * x, 0.5, 0.82 + 1.5 * z] as const };
}

/** A diamond of paper a metre and a bit long, facing +z, with a tail of small bows. */
function kiteShape() {
  const sail = new THREE.BufferGeometry().setFromPoints(
    [
      [0, 0.65, 0],
      [-0.5, 0.15, 0],
      [0.5, 0.15, 0],
      [-0.5, 0.15, 0],
      [0, -0.65, 0],
      [0.5, 0.15, 0],
    ].map((p) => new THREE.Vector3(...p)),
  );
  sail.computeVertexNormals();
  return mergeGeometries([
    part(sail, 0xffffff),
    ...[1, 2, 3, 4].map((i) =>
      part(
        new THREE.PlaneGeometry(0.16, 0.07).toNonIndexed(),
        i % 2 ? 0xffd23f : 0xffffff,
        0.07 * Math.sin(i * 2),
        -0.65 - i * 0.28,
      ),
    ),
  ])!;
}
const KITES = [0xc62f3c, 0x2a55a8, 0x1f8a5b];
/** Points of a string from hand to kite, for its sag. */
const REACH = 6;

/** Where a kite is `t` seconds on, from the hand that holds it and the way its flyer faces. */
export function aloft(hand: THREE.Vector3, yaw: number, i: number, t: number, out = new THREE.Vector3()) {
  const along = 7 + i + 0.8 * Math.sin(t * 0.5 + i * 2);
  const across = 1.3 * Math.sin(t * 0.7 + i * 1.7);
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  return out.set(
    hand.x + s * along + c * across,
    hand.y + 8 + 1.2 * i + 0.6 * Math.sin(t * 1.1 + i),
    hand.z + c * along - s * across,
  );
}

/** Strings of little flags across the walking aisle of Chorsu's rows. */
function bunting(floor: (x: number, z: number) => number) {
  const colours = [0xc62f3c, 0xe0a12a, 0x1f8a5b, 0x2a55a8, 0xf4f1ea];
  const flags: THREE.BufferGeometry[] = [];
  let n = 0;
  for (let degrees = ARC.from + 3; degrees < ARC.to; degrees += 6) {
    const a = (degrees * Math.PI) / 180;
    for (let k = 0; k < 14; k++) {
      const r = AISLES[0] - 3.25 + k * 0.5;
      const [x, z] = [CENTRE.x + r * Math.sin(a), CENTRE.z + r * Math.cos(a)];
      // A pennant, broad at the string, sagging towards the middle of its run.
      const sag = 0.35 * Math.sin((Math.PI * k) / 13);
      const flag = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.17, 0, 0),
        new THREE.Vector3(0, -0.36, 0),
        new THREE.Vector3(0.17, 0, 0),
      ]);
      flag.computeVertexNormals();
      flag.rotateY(a + Math.PI / 2);
      flags.push(part(flag, colours[n++ % colours.length], x, floor(x, z) + 3.6 - sag, z));
    }
  }
  return mergeGeometries(flags)!;
}

const DOWN = new THREE.Vector3(0, -1, 0);

/** Points along the rows where the ground is asked and the flags are looked for. */
const ROWS = [ARC.from, ARC.from / 2, 0, ARC.to / 2, ARC.to].map((degrees) => {
  const a = (degrees * Math.PI) / 180;
  return [CENTRE.x + AISLES[0] * Math.sin(a), CENTRE.z + AISLES[0] * Math.cos(a)] as const;
});

export function startNavruz(
  scene: THREE.Scene,
  crowd: Pick<Crowd, 'add' | 'remove' | 'clips' | 'seconds'>,
  camera: THREE.Camera,
  {
    tier,
    winter,
    show,
    floor,
    particles,
    volume,
    movers,
    material,
    lamps,
  }: Omit<Festive, 'tier'> & { tier: keyof typeof SUMALAK },
) {
  const music = startMusic(['low', 'rim']);
  const souls = navruz(winter).slice(0, SUMALAK[tier]);
  const flyers = souls.flatMap((s, i) => (s.action === 'kite' ? [i] : []));
  const thin = new THREE.Object3D();
  let stick: THREE.Mesh | undefined;
  let kites: THREE.InstancedMesh | undefined;
  let strings: THREE.LineSegments | undefined;

  function things() {
    const solid = material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const paper = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    // A weak phone gets one draw call less: the paddle stands still in the pot, and there is no steam.
    const still = tier === 'low';
    const rest = stirring(0);
    const laid = () => {
      const shaft = paddle().applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(
          DOWN,
          new THREE.Vector3(...rest.blade).sub(new THREE.Vector3(...rest.hands)).normalize(),
        ),
      );
      // From the cook's frame (0.85 m short of the pot) into the pot's own.
      shaft.translate(rest.hands[0], rest.hands[1], rest.hands[2] - 0.85).rotateY(NAVRUZ.yaw);
      return mergeGeometries([cauldron(), shaft])!;
    };
    const pot = new THREE.Mesh(still ? laid() : cauldron(), solid);
    pot.position.set(NAVRUZ.x, floor(NAVRUZ.x, NAVRUZ.z), NAVRUZ.z);
    pot.userData.stands = true;
    pot.castShadow = pot.receiveShadow = !still;
    stick = still ? undefined : new THREE.Mesh(paddle(), solid);
    kites = new THREE.InstancedMesh(kiteShape(), paper, flyers.length);
    for (let i = 0; i < flyers.length; i++) kites.setColorAt(i, new THREE.Color(KITES[i % KITES.length]));
    kites.frustumCulled = false;
    const points = new THREE.Float32BufferAttribute(new Float32Array(flyers.length * REACH * 6), 3);
    strings = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', points),
      new THREE.LineBasicMaterial({ color: 0xd8d4c8 }),
    );
    strings.frustumCulled = false;
    return [pot, ...(stick ? [stick] : []), kites, strings];
  }

  /** The fire under the pot, for those who stir on into the dusk. */
  const lit = (on: boolean) => {
    const y = floor(NAVRUZ.x, NAVRUZ.z) + 2.5;
    const fire: Lamp = { x: NAVRUZ.x, y, z: NAVRUZ.z, height: 2.5, colour: [1, 0.55, 0.2], power: 0.6, reach: 12 };
    lamps?.set('navruz', on ? [fire] : []);
  };
  const all = startGathering(scene, crowd, camera, { place: NAVRUZ, souls, show, floor, movers, things, lit });
  const hand = new THREE.Vector3();
  const kite = new THREE.Vector3();
  const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
  let t = 0;
  const owed = [0, 0];
  let puffs: ReturnType<Particles['kind']>[] | undefined;
  let flags: THREE.Mesh | undefined;
  let cloth: THREE.Material | undefined;
  /** The ground under the rows when the flags were hung: the sum of it at a few points. */
  let hung = 0;
  let age = 0;

  /** The paddle, the kites and their strings, `t` seconds into the show. */
  function move() {
    const cook = all.people[0];
    const { hands, blade } = stirring(t);
    const [s, c] = [Math.sin(cook.yaw), Math.cos(cook.yaw)];
    const world = ([x, y, z]: readonly number[], out: THREE.Vector3) =>
      out.set(cook.position.x + c * x + s * z, cook.position.y + y, cook.position.z - s * x + c * z);
    if (stick) {
      world(hands, stick.position);
      world(blade, to).sub(stick.position).normalize();
      stick.quaternion.setFromUnitVectors(DOWN, to);
    }
    const points = strings!.geometry.getAttribute('position');
    for (const [k, i] of flyers.entries()) {
      const p = all.people[i];
      const [sin, cos] = [Math.sin(p.yaw), Math.cos(p.yaw)];
      const up = p.look.child ? 1.25 : 1.75;
      hand.set(p.position.x - 0.18 * cos + 0.3 * sin, p.position.y + up, p.position.z + 0.18 * sin + 0.3 * cos);
      aloft(hand, p.yaw, k, t, kite);
      thin.position.copy(kite);
      thin.rotation.set(-0.5, p.yaw + Math.PI, 0.25 * Math.sin(t * 1.3 + k), 'YXZ');
      thin.updateMatrix();
      kites!.setMatrixAt(k, thin.matrix);
      const at = (n: number, out: THREE.Vector3) => {
        const f = n / REACH;
        out.lerpVectors(hand, kite, f).y -= Math.sin(Math.PI * f) * 0.9;
        return out;
      };
      for (let n = 0; n < REACH; n++) {
        at(n, from);
        at(n + 1, to);
        points.setXYZ((k * REACH + n) * 2, from.x, from.y, from.z);
        points.setXYZ((k * REACH + n) * 2 + 1, to.x, to.y, to.z);
      }
    }
    points.needsUpdate = true;
    kites!.instanceMatrix.needsUpdate = true;
  }

  /** Steam off the pot and embers under it. */
  function smoke(dt: number) {
    puffs ??= [
      particles!.kind({
        look: 'smoke',
        life: [2, 3.5],
        size: [0.2, 0.8],
        colour: 0xf4f1ea,
        alpha: 0.3,
        drag: 1,
        weight: -0.5,
      }),
      particles!.kind({
        look: 'spark',
        life: [0.4, 1],
        size: [0.02, 0.01],
        colour: 0xff9a2e,
        end: 0xb3200a,
        alpha: 1,
        shine: 3,
        drag: 0.6,
        weight: -1.5,
      }),
    ];
    const y = floor(NAVRUZ.x, NAVRUZ.z);
    for (owed[0] += dt * 5; owed[0] >= 1; owed[0]--) puffs[0].emit(NAVRUZ.x, y + 0.75, NAVRUZ.z, 0, 0.4, 0, 0.25, 1);
    for (owed[1] += dt * 6; owed[1] >= 1; owed[1]--) puffs[1].emit(NAVRUZ.x, y + 0.2, NAVRUZ.z, 0, 0.3, 0, 0.7, 1);
  }

  /** Chorsu's flags: hung and taken down unseen or far off, as the people come and go. */
  function hang(now: { at: number } | undefined) {
    const far = Math.hypot(camera.position.x - CENTRE.x, camera.position.z - CENTRE.z);
    const ground = ROWS.reduce((sum, [x, z]) => sum + floor(x, z), 0);
    const seen = () => ROWS.some(([x, z]) => !unseen(camera, FLAGS + 40)(x, floor(x, z) + 3, z));
    if (!flags?.parent) {
      if (!now || tier === 'low' || far >= FLAGS) return;
      if (age >= FRESH && now.at >= 5 && far <= UNNOTICED && seen()) return;
      cloth ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
      flags ??= new THREE.Mesh(undefined, cloth);
      scene.add(flags);
      hung = Number.NaN;
    } else if (far > FLAGS + 40 || (!now && !seen())) {
      scene.remove(flags);
      return;
    }
    // Hung before the ground there had come (see startGathering): hung again, on the spot.
    if (!(Math.abs(ground - hung) <= 0.5)) {
      hung = ground;
      flags.geometry.dispose();
      flags.geometry = bunting(floor);
    }
  }

  return {
    people: all.people,
    update(dt: number) {
      const { now, far } = all.update(dt);
      music.update(now?.at, far, volume?.() ?? 1);
      age += dt;
      hang(now);
      if (!all.people.length) return;
      // After the show the paddle rests where it is; the kites stay up.
      t = now ? now.at : t;
      move();
      if (now && particles && tier !== 'low' && far < 80) smoke(dt);
    },
  };
}
