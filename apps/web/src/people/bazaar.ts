// Chorsu's market: who sells, who buys and who walks, at art's stalls in the square (landmarks/market.ts) and at the
// counters round it that the city has (world/stands.ts). They are there by day while somebody is near, and they give way
// to cars and players as the passers-by do.
import * as THREE from 'three';
import { MARKET } from '../landmarks/market.ts';
import type { Stand } from '../world/stands.ts';
import type { Crowd, Person } from './crowd.ts';
import { giveWay, inCar, type Mover } from './dodge.ts';
import { type Kind, lookFor, trader, withBag } from './looks.ts';
import { at, number } from './mahalla.ts';
import { type Action, STANDS } from './motion.ts';
import { unseen } from './pedestrians.ts';

/** The dome's middle. */
export const CENTRE = { x: -3733, z: -1720 };
/** The clear way between the stalls: metres from the middle, and the arc in degrees, from south towards east. (One
 * more runs at 48 m, but a counter of the city stands on it.) */
export const AISLES = [61];
export const ARC = { from: -46, to: 40 };

export interface Soul {
  x: number;
  z: number;
  yaw: number;
  kind: Kind;
  /** What one does while standing; how one waits otherwise comes from the number (motion.ts STANDS). */
  action?: Action;
  seller?: boolean;
  bag?: boolean;
  /** Walks an aisle up and down: metres from the middle, m/s, and where along the arc (0–2) at time nought. */
  aisle?: { radius: number; speed: number; start: number };
}

/** Everybody who stands at the market, the same every time. */
export function standing(winter = false): Soul[] {
  const man = (i: number): Kind =>
    i % 3 === 0 ? 'elder-man' : winter ? 'man-winter' : i % 3 === 1 ? 'man-doppi' : 'man';
  const woman = (i: number): Kind =>
    winter ? 'woman-winter' : i % 4 === 0 ? 'elder-woman' : i % 4 === 1 ? 'woman-atlas' : 'woman';
  const out: Soul[] = [];
  let stalls = 0;
  let rows = 0;
  let carts = 0;
  let crates = 0;
  for (const [n, s] of MARKET.entries()) {
    const put = (side: number, ahead: number, turn: number, kind: Kind, more: Partial<Soul> = {}) => {
      const [x, z] = at(s, side, ahead);
      out.push({ x, z, yaw: s.yaw + turn, kind, ...more });
    };
    const keeper = n % 3 === 2 ? woman(n) : man(n);
    if (s.code.startsWith('stall-')) {
      // By turns: calling out, bargaining, waiting alone, serving two, serving one with full bags.
      const turn = stalls++ % 5;
      put(0, -0.8, 0, keeper, { seller: true, action: turn === 0 ? 'wave' : turn === 1 ? 'talk' : undefined });
      if (turn === 1) put(0.3, 1.25, Math.PI, woman(n + 1), { action: 'talk' });
      if (turn === 3) {
        put(-0.45, 1.25, Math.PI, man(n + 1), { action: 'talk' });
        put(0.5, 1.3, Math.PI, woman(n + 2), { bag: true });
      }
      if (turn === 4) put(-0.3, 1.25, Math.PI, woman(n), { bag: true });
    } else if (s.code.startsWith('prop-bazaar-row')) {
      const turn = rows++ % 3;
      put(0, 0.3, 0, keeper, { seller: true, action: turn === 0 ? 'talk' : undefined });
      if (turn !== 2) put(0.6, 1.7, Math.PI, man(n + 1), { bag: turn === 1, action: turn === 0 ? 'talk' : undefined });
    } else if (s.code.startsWith('prop-melon')) {
      put(0, -0.95, 0, man(n), { seller: true });
      put(0.4, 1.4, Math.PI, woman(n + 1), { action: 'talk' });
    } else if (s.code === 'prop-tandir') {
      // The baker reaches into the oven, their back to the square.
      put(0, 0.95, Math.PI, winter ? 'man-winter' : 'man-doppi', { seller: true, action: 'door' });
    } else if (s.code === 'cart' && carts++ % 2 === 0) {
      // Loading the handcart.
      put(0, -1.15, 0, man(n + 1), { action: 'door' });
    } else if (s.code === 'crates' && crates++ % 5 === 0) {
      // A porter's rest on the ground beside the boxes.
      put(0, 1.1, 0, man(n), { action: 'rest' });
    }
  }
  return out;
}

/** Those who walk the aisles: shoppers, some with their bags, at their own pace. */
export function strollers(winter = false): Soul[] {
  const kinds: Kind[] = winter
    ? ['man-winter', 'woman-winter']
    : ['man', 'woman', 'man-doppi', 'woman-atlas', 'elder-man'];
  return Array.from({ length: 14 }, (_, i) => ({
    x: 0,
    z: 0,
    yaw: 0,
    kind: kinds[i % kinds.length],
    bag: i % 2 === 0,
    aisle: {
      radius: AISLES[i % AISLES.length] + (i % 4 < 2 ? -0.5 : 0.5),
      speed: 0.55 + (i % 5) * 0.08,
      start: (i * 0.29) % 2,
    },
  }));
}

/** Where a stroller is `t` seconds on: up the arc and back again. */
export function along({ radius, speed, start }: NonNullable<Soul['aisle']>, t: number) {
  const span = ((ARC.to - ARC.from) * Math.PI) / 180;
  const way = (start + (t * speed) / (radius * span)) % 2;
  const a = (ARC.from * Math.PI) / 180 + span * (way < 1 ? way : 2 - way);
  const dir = way < 1 ? 1 : -1;
  return {
    x: CENTRE.x + radius * Math.sin(a),
    z: CENTRE.z + radius * Math.cos(a),
    yaw: Math.atan2(Math.cos(a) * dir, -Math.sin(a) * dir),
  };
}

/** Metres: a car nearer than this to somebody may be on them within the second and a half that is looked ahead. */
const NEAR = 20;
/** Metres from the camera within which the city's counters have their people. */
export const COUNTERS = 60;

/** The city's counters: every other one has somebody behind it, and every eighth of those a buyer before it. */
export function counters(stands: readonly Stand[], winter = false): (Soul & { key: string })[] {
  const out: (Soul & { key: string })[] = [];
  for (const s of stands) {
    if (!s.code.startsWith('prop-bazaar-row')) continue;
    const key = `${s.x.toFixed(1)} ${s.z.toFixed(1)}`;
    const h = number(key);
    if (h % 2) continue;
    const winterKind: Kind = h % 3 ? 'man-winter' : 'woman-winter';
    const kinds: Kind[] = ['man', 'woman', 'man-doppi', 'woman-atlas', 'elder-man', 'elder-woman'];
    const buyer = (h >>> 1) % 8 === 0;
    const [x, z] = at(s, 0, 0.3);
    const action = buyer ? 'talk' : (h >>> 4) % 5 === 0 ? 'wave' : undefined;
    out.push({ key, x, z, yaw: s.yaw, kind: winter ? winterKind : kinds[(h >>> 8) % 6], seller: true, action });
    if (!buyer) continue;
    const [bx, bz] = at(s, 0.6, 1.7);
    out.push({
      key: `${key} +`,
      x: bx,
      z: bz,
      yaw: s.yaw + Math.PI,
      kind: winter ? 'woman-winter' : kinds[(h >>> 11) % 6],
      action: 'talk',
      bag: h % 4 === 0,
    });
  }
  return out;
}

export const open = (hour: number) => hour >= 7 && hour < 19;

/**
 * How near the dome's middle one must be for the square's people (a weak phone draws none of the square's stalls, so it
 * has none of their people: landmarks/street.ts), and how many are drawn at most, the nearest first.
 * The passers-by are fewer by as many, so that the crowd as a whole does not grow.
 */
export const SHOWN = { low: { square: 0, most: 7 }, mid: { square: 150, most: 40 }, high: { square: 220, most: 90 } };

export function startBazaar(
  crowd: Pick<Crowd, 'add' | 'remove'>,
  floor: (x: number, z: number) => number,
  camera: THREE.Camera,
  options: {
    tier: keyof typeof SHOWN;
    hour: () => number;
    winter?: boolean;
    movers?: (dt: number) => Mover[];
    stands?: (x: number, z: number, far: number) => readonly Stand[];
  },
) {
  const { tier, hour, winter = false, movers, stands } = options;
  const { square: within, most } = SHOWN[tier];
  type Candidate = Soul & { key: string; seed: number };
  const square: Candidate[] = [...standing(winter), ...strollers(winter)].map((soul, i) => ({
    ...soul,
    key: `m${i}`,
    seed: 9000 + i,
  }));
  const there = new Map<string, { person: Person; soul: Candidate }>();
  let t = 0;
  let due = 0;

  const home = (soul: Soul) => (soul.aisle ? along(soul.aisle, t) : soul);

  function add(soul: Candidate) {
    let look = lookFor(soul.seed, soul.kind, winter);
    if (soul.seller) look = trader(look, soul.seed);
    if (soul.bag) look = withBag(look, soul.seed);
    const spot = home(soul);
    return crowd.add(look, {
      position: new THREE.Vector3(spot.x, floor(spot.x, spot.z), spot.z),
      yaw: spot.yaw,
      speed: soul.aisle?.speed ?? 0,
      action: soul.action === 'door' ? undefined : soul.action,
      // A full hand hangs; it is not put behind the back or to the hip.
      stand: soul.bag ? 'idle' : STANDS[soul.seed % STANDS.length],
    });
  }

  /** Who should be there now: the nearest of the square's people and of those at the counters. */
  function wanted() {
    const { x, z } = camera.position;
    if (!open(hour())) return [];
    const all = [
      ...(Math.hypot(x - CENTRE.x, z - CENTRE.z) < within ? square : []),
      ...counters(stands?.(x, z, COUNTERS) ?? [], winter).map((soul) => ({ ...soul, seed: number(soul.key) })),
    ]
      .map((soul) => [Math.hypot(home(soul).x - x, home(soul).z - z), soul] as const)
      .sort((a, b) => a[0] - b[0]);
    const out: Candidate[] = [];
    for (const [, soul] of all) {
      if (out.length === most) break;
      // A counter of the city may stand where the square has one of its own: one seller is enough.
      if (soul.aisle || !out.some((o) => !o.aisle && Math.hypot(o.x - soul.x, o.z - soul.z) < 0.5)) out.push(soul);
    }
    return out;
  }

  /** Nobody vanishes in sight: who is no longer wanted goes when not looked at, and only then is the place free. */
  function choose() {
    const list = wanted();
    const keys = new Set(list.map((soul) => soul.key));
    const hidden = unseen(camera, Math.max(within, 2 * COUNTERS));
    for (const [key, { person }] of there) {
      const { x, z } = person.position;
      // The ground of a tile may have come since they did.
      const y = (person.position.y = floor(x, z));
      if (keys.has(key) || !hidden(x, y, z)) continue;
      crowd.remove(person);
      there.delete(key);
    }
    for (const soul of list) {
      if (there.size >= most) break;
      if (!there.has(soul.key)) there.set(soul.key, { soul, person: add(soul) });
    }
  }

  return {
    get people() {
      return [...there.values()].map((p) => p.person);
    },
    update(dt: number) {
      t += dt;
      due -= dt;
      if (due <= 0) {
        due = 0.5;
        choose();
      }
      if (!there.size) return;
      const about = movers?.(dt) ?? [];
      for (const { person, soul } of there.values()) {
        const { x: px, z: pz } = person.position;
        const to = home(soul);
        const away = Math.hypot(px - to.x, pz - to.z) > 0.01;
        // A coming car is heeded ahead of time, as the passers-by heed it; somebody on foot only when upon one.
        const coming = about.some((m) => Math.abs(m.speed) > 0.5 && Math.hypot(m.x - to.x, m.z - to.z) < NEAR);
        if (soul.aisle || away || coming || inCar(to.x, to.z, about)) {
          const [x, z] = giveWay(person.position, to, about, dt);
          person.speed = dt > 0 ? Math.hypot(x - px, z - pz) / dt : 0;
          person.position.set(x, floor(x, z), z);
          person.yaw = person.speed > 0.05 ? Math.atan2(x - px, z - pz) : to.yaw;
        } else {
          person.speed = 0;
          person.yaw = to.yaw;
          // Reaching into the oven or onto the cart is done once, again and again.
          if (soul.action === 'door' && !person.action) person.action = 'door';
        }
      }
    },
  };
}
