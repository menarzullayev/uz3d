// The city's festivals as people, when the city's shows say so (packages/core/src/rules/shows.ts, by the clock everybody
// shares). Here: what every such gathering does, and the wedding before the gate of a wedding hall: the couple, the
// karnay, the surnay and the doiras, dancers, guests who clap and film, children beside them; petals and music.
import type { Show } from '@uz3d/core/rules/shows';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Lamp } from '../engine/lamps.ts';
import type { Particles } from '../engine/particles.ts';
import type { Crowd, Person } from './crowd.ts';
import { giveWay, inCar, type Mover } from './dodge.ts';
import { holding, type Look, lookFor, PALETTE } from './looks.ts';
import type { Action } from './motion.ts';
import { startMusic } from './music.ts';
import { unseen } from './pedestrians.ts';

/** Where the wedding is: on the paved ground beside the pool, some 90 m from the street where the server puts a new
 * player. `yaw`: the way the gate faces, the yard before it, towards the road. */
export const TOYXONA = { x: 72, z: -184, yaw: -Math.PI / 2 };
/** How many of its people are drawn; the first of the list are the ones without whom it is no wedding. */
export const GUESTS = { low: 14, mid: 24, high: 34 };
/** Metres within which it is made, and beyond which it is put away. */
const [NEAR, FAR] = [180, 220];
/** Metres from which a crowd appearing is not noticed: a person is a dozen pixels tall. */
export const UNNOTICED = 120;
/** Seconds after the start in which the city is still coming into sight anyway. */
export const FRESH = 10;
/** Metres: a car nearer than this to somebody may be on them within the second and a half that is looked ahead. */
const HEED = 20;
/** Who holds something that stays in the hand: still, not put down, when the show is over. */
const PLAYS = new Set<Action | undefined>(['karnay', 'surnay', 'doira', 'stir', 'kite']);

export interface Soul {
  look: Look;
  /** Metres out from the gate into the yard, and to the side of it. */
  ahead: number;
  side: number;
  /** Where one faces: to a point, as ahead and side. */
  to: [number, number];
  action?: Action;
  /** Where in the action one is when the show's clock is at its start, 0..1: not everybody claps as one. */
  offset?: number;
}

function dressed(seed: number, winter: boolean, layers: Look['layers']): Look {
  return { ...lookFor(seed, 'man', winter, 'feast'), layers };
}

/** Everybody at the wedding, the most needed first. */
export function wedding(winter = false): Soul[] {
  const out: Soul[] = [];
  const add = (look: Look, ahead: number, side: number, to: [number, number], action?: Action) =>
    out.push({ look, ahead, side, to, action });
  const chapan = (i: number) => PALETTE.chapan[i % PALETTE.chapan.length];
  const player = (seed: number) =>
    dressed(seed, winter, [
      { name: 'chapan', colour: chapan(seed) },
      { name: 'doppi', colour: 0x17171a },
    ]);
  const bride = lookFor(7001, 'woman', false, 'feast');
  add(
    {
      ...bride,
      layers: [
        { name: 'koylak', colour: 0xf6f2ea },
        { name: 'romol', colour: 0xfbfaf6 },
      ],
    },
    1.4,
    0.34,
    [9, 0.34],
  );
  add(player(1), 1.4, -0.34, [9, -0.34]);
  const [karnay, surnay, doira] = ['karnay', 'surnay', 'doira'] as const;
  // Those who blow and strike stand in two wings and face the dancers.
  const band = [
    [karnay, 2.6, -3.4],
    [karnay, 2.6, 3.4],
    [surnay, 3.6, -3.2],
    [doira, 3.6, 3.2],
    [doira, 4.6, 3.4],
  ] as const;
  for (const [i, [name, ahead, side]] of band.entries()) add(holding(player(11 + i), name), ahead, side, [5, 0], name);
  // Four dance, a pair on each side of the aisle, facing across it.
  const ring: [number, number] = [4.8, 0];
  for (let i = 0; i < 4; i++) {
    const [ahead, side] = [i < 2 ? 4 : 5.6, i % 2 ? 1.5 : -1.5];
    const kind = i % 2 ? 'woman-atlas' : 'man-doppi';
    add(lookFor(31 + i, kind, winter, 'feast'), ahead, side, [ahead, -side], 'dance');
  }
  // Guests in an arc round the dancers' far side, some filming, most clapping. An aisle is left open down the middle,
  // so that the couple is seen from afar.
  for (let i = 0; i < 20; i++) {
    const half = i % 2 ? 1 : -1;
    const n = Math.floor((i < 12 ? i : i - 12) / 2);
    const a = half * (i < 12 ? 0.5 + n * 0.17 : 0.55 + n * 0.24);
    const r = i < 12 ? 3.4 : 4.6;
    const filming = i % 5 === 2;
    const look = lookFor(101 + i, undefined, winter, 'feast');
    const at: [number, number] = [ring[0] + r * Math.cos(a), r * Math.sin(a)];
    add(filming ? holding(look, 'telefon') : look, at[0], at[1], ring, filming ? 'film' : 'clap');
    // Children stand beside a grown-up, never alone.
    if (i < 3) add(lookFor(201 + i, i % 2 ? 'girl' : 'boy', winter), at[0] + 0.5, at[1] + half * 0.2, ring, 'clap');
  }
  return out;
}

/** The point of the city that is `ahead` of the gate and `side` of it. */
export function spot(ahead: number, side: number, gate = TOYXONA) {
  const [s, c] = [Math.sin(gate.yaw), Math.cos(gate.yaw)];
  return { x: gate.x + s * ahead + c * side, z: gate.z + c * ahead - s * side };
}

/** The wedding gate until art's model comes: two posts, a beam and a string of little flags. */
function gate() {
  const box = (w: number, h: number, d: number, x: number, y: number, hex: number) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, 0).toNonIndexed();
    const c = new THREE.Color(hex);
    const colour = Array.from({ length: g.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat();
    return g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  };
  return mergeGeometries([
    ...[-2.6, 2.6].map((x) => box(0.35, 3.6, 0.35, x, 1.8, 0xf1ead8)),
    box(5.9, 0.5, 0.4, 0, 3.85, 0xf1ead8),
    box(5.6, 0.12, 0.44, 0, 4.18, 0xc9a227),
    ...Array.from({ length: 15 }, (_, i) =>
      box(0.22, 0.28, 0.02, -2.1 + i * 0.3, 3.45, [0xc62f3c, 0xe0a12a, 0x1f8a5b, 0x2a55a8][i % 4]),
    ),
  ])!;
}

export interface Festive {
  tier: keyof typeof GUESTS;
  winter: boolean;
  /** The show that goes on now, if any and if its effect is wanted. */
  show(): Show | undefined;
  /** Metres under the people's feet. */
  floor(x: number, z: number): number;
  particles?: Particles;
  /** The game's own sound volume, 0..1. */
  volume?(): number;
  movers?(dt: number): Mover[];
  material?: THREE.Material;
  /** The city's lamps (stage.lamps): a gathering hangs its own among them, for the night. */
  lamps?: { set(source: string, lamps: readonly Lamp[]): void };
}

export interface Gathering extends Pick<Festive, 'show' | 'floor' | 'movers'> {
  /** The middle of it and the way it faces; the souls' `ahead` and `side` are counted from here. */
  place: typeof TOYXONA;
  souls: Soul[];
  /** What stands there with them; asked once, put in and taken out with the people. */
  things?(): THREE.Object3D[];
  /** Its lamps are to be hung (again, when the ground under it has changed) or taken down. */
  lit?(on: boolean): void;
}

type Crowding = Pick<Crowd, 'add' | 'remove' | 'clips' | 'seconds'>;

export function startGathering(
  scene: THREE.Scene,
  crowd: Crowding,
  camera: THREE.Camera,
  { place, souls, show, floor, movers, things, lit }: Gathering,
) {
  const people: Person[] = [];
  let stuff: THREE.Object3D[] = [];
  let age = 0;
  let settle = 0;
  /** The ground its lamps were hung over. */
  let under: number | undefined;

  function open() {
    settle = 0;
    if (!stuff.length) stuff = things?.() ?? [];
    if (stuff.length) scene.add(...stuff);
    for (const soul of souls) {
      const { x, z } = spot(soul.ahead, soul.side, place);
      const to = spot(...soul.to, place);
      const yaw = Math.atan2(to.x - x, to.z - z);
      const position = new THREE.Vector3(x, floor(x, z), z);
      people.push(crowd.add(soul.look, { position, yaw, action: soul.action }));
    }
  }

  function close() {
    for (const p of people.splice(0)) crowd.remove(p);
    if (stuff.length) scene.remove(...stuff);
    under = undefined;
    lit?.(false);
  }

  return {
    people,
    /** One frame; says what show is on and how far the camera is from the place. */
    update(dt: number) {
      const now = show();
      age += dt;
      const far = Math.hypot(camera.position.x - place.x, camera.position.z - place.z);
      // Anybody's place in view counts, not only the middle's: one at the edge must not vanish before one's eyes.
      const seen = () => {
        const hidden = unseen(camera, FAR);
        return souls.some((soul) => {
          const { x, z } = spot(soul.ahead, soul.side, place);
          return !hidden(x, floor(x, z), z);
        });
      };
      // Guests do not appear before one's eyes, unless the show or the game is just beginning, or it is far off.
      if (now && !people.length && far < NEAR && (age < FRESH || now.at < 5 || far > UNNOTICED || !seen())) open();
      else if (people.length && (far > FAR || (!now && !seen()))) close();
      if (!people.length) return { now, far };
      // The ground answers 0 until its tile has come (ground.ts), so everything is set down again once a second.
      settle -= dt;
      if (settle <= 0) {
        settle = 1;
        // Of the things only those that stand on the ground: the others are placed by their own scene.
        for (const thing of [...stuff.filter((t) => t.userData.stands), ...people]) {
          const at = thing.position;
          at.y = floor(at.x, at.z);
        }
        const ground = floor(place.x, place.z);
        if (ground !== under) {
          under = ground;
          lit?.(true);
        }
      }
      const about = movers?.(dt) ?? [];
      for (const [i, p] of people.entries()) {
        const soul = souls[i];
        // When the show is over, while somebody still looks: the others stand, a musician holds his instrument still.
        p.action = now || PLAYS.has(soul.action) ? soul.action : undefined;
        const home = spot(soul.ahead, soul.side, place);
        const { x: px, z: pz } = p.position;
        const away = Math.hypot(px - home.x, pz - home.z) > 0.01;
        const to = spot(...soul.to, place);
        const facing = Math.atan2(to.x - home.x, to.z - home.z);
        // A coming car is heeded ahead of time, as the passers-by heed it; somebody on foot only when upon one.
        const coming = about.some((m) => Math.abs(m.speed) > 0.5 && Math.hypot(m.x - home.x, m.z - home.z) < HEED);
        if (away || coming || inCar(home.x, home.z, about)) {
          const [x, z] = giveWay(p.position, home, about, dt);
          p.speed = dt > 0 ? Math.hypot(x - px, z - pz) / dt : 0;
          p.position.set(x, floor(x, z), z);
          p.yaw = p.speed > 0.05 ? Math.atan2(x - px, z - pz) : facing;
        } else {
          p.speed = 0;
          p.yaw = facing;
          // The hands go by the show's clock: the stroke one hears is the stroke one sees.
          if (soul.action && p.motion?.clip === soul.action) {
            const span = crowd.clips[`${soul.look.body}_${soul.action}`];
            const turns = now ? now.at / crowd.seconds(soul.look.body, soul.action) + (soul.offset ?? 0) : 0;
            p.motion.time = (turns % 1) * span.frames;
          }
        }
      }
      return { now, far };
    },
  };
}

export function startFestive(
  scene: THREE.Scene,
  crowd: Crowding,
  camera: THREE.Camera,
  { tier, winter, show, floor, particles, volume, movers, material, lamps }: Festive,
) {
  const music = startMusic();
  let petals: ReturnType<Particles['kind']> | undefined;
  let owed = 0;
  const arch = () => {
    const mesh = new THREE.Mesh(
      gate(),
      material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    );
    mesh.rotation.y = TOYXONA.yaw;
    mesh.userData.stands = true;
    mesh.castShadow = mesh.receiveShadow = tier !== 'low';
    mesh.position.set(TOYXONA.x, floor(TOYXONA.x, TOYXONA.z), TOYXONA.z);
    return [mesh];
  };
  const souls = wedding(winter).slice(0, GUESTS[tier]);
  /** A lantern on each post of the gate and one over the dancers: their light is the city's lamps', seen by night. */
  const lit = (on: boolean) => {
    const lantern = (ahead: number, side: number, height: number, power: number, reach: number): Lamp => {
      const { x, z } = spot(ahead, side);
      return { x, y: floor(x, z) + height, z, height, colour: [1, 0.72, 0.42], power, reach };
    };
    lamps?.set(
      'wedding',
      on ? [lantern(0, -2.6, 4.3, 0.6, 14), lantern(0, 2.6, 4.3, 0.6, 14), lantern(5, 0, 5, 0.7, 16)] : [],
    );
  };
  const all = startGathering(scene, crowd, camera, {
    place: TOYXONA,
    souls,
    show,
    floor,
    movers,
    things: arch,
    lit,
  });

  return {
    people: all.people,
    update(dt: number) {
      const { now, far } = all.update(dt);
      music.update(now?.at, far, volume?.() ?? 1);
      if (!now || !particles || !all.people.length || far >= 60) return;
      petals ??= particles.kind({
        look: 'petal',
        life: [2.5, 4],
        size: [0.05, 0.04],
        colour: 0xf29bb0,
        end: 0xfff1f4,
        alpha: 0.95,
        drag: 1.6,
        weight: 1.1,
      });
      const couple = spot(1.4, 0);
      for (owed += dt * 14; owed >= 1; owed--)
        petals.emit(couple.x, floor(couple.x, couple.z) + 3.2, couple.z, 0, -0.2, 0, 0.9, 1);
    },
  };
}
