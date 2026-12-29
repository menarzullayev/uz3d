import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MARKET } from '../../src/landmarks/market.ts';
import {
  AISLES,
  along,
  CENTRE,
  COUNTERS,
  counters,
  open,
  type SHOWN,
  standing,
  startBazaar,
  strollers,
} from '../../src/people/bazaar.ts';
import { PARTS } from '../../src/people/crowd.ts';
import type { Mover } from '../../src/people/dodge.ts';

/** Metres round its middle an item of the market takes. */
const size = (code: string) => (code.startsWith('prop-bazaar') ? 1.6 : code.startsWith('plant') ? 0.8 : 0.7);

test('the market is busy: forty and more people at a dozen things', () => {
  for (const winter of [false, true]) {
    const all = [...standing(winter), ...strollers(winter)];
    assert.ok(all.length >= 40, `${all.length} people`);
    assert.ok(all.filter((s) => s.seller).length >= 30);
    assert.ok(all.filter((s) => s.bag).length >= 10);
    const doings = new Set(
      all.map((s) => `${s.seller ? 'seller' : s.aisle ? 'walks' : 'other'} ${s.action} ${s.bag ?? false}`),
    );
    // With the four ways of waiting (motion.ts) on top, far past a dozen.
    assert.ok(doings.size >= 9, [...doings].join(', '));
  }
});

test('nobody stands in a stall or in somebody else', () => {
  const all = standing();
  for (const [i, p] of all.entries()) {
    for (const q of all.slice(i + 1))
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 0.45, `two at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`);
    const inside = MARKET.filter(
      (m) => !m.code.startsWith('prop-bazaar') && Math.hypot(p.x - m.x, p.z - m.z) < size(m.code) * 0.7,
    );
    assert.deepEqual(
      inside.map((m) => m.code),
      [],
      `at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`,
    );
  }
});

test('the walkers keep to ways that are clear, and go on without jumps', () => {
  for (const radius of AISLES)
    for (const off of [-0.5, 0.5])
      for (let t = 0; t < 200; t += 0.5) {
        const walk = { radius: radius + off, speed: 1, start: 0 };
        const p = along(walk, t);
        const hit = MARKET.find((m) => Math.hypot(p.x - m.x, p.z - m.z) < size(m.code) + 0.3);
        assert.equal(hit, undefined, `${hit?.code} on the way at ${radius + off} m`);
        const q = along(walk, t + 0.1);
        assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 0.11);
      }
});

/** Counters of the city in a line, four metres apart, away from the square. */
const line = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ code: 'prop-bazaar-row-2', x: i * 4, y: 0, z: 0, yaw: 0 }));

test('every other counter of the city has a seller behind it, and a few a buyer before it', () => {
  const souls = counters(line(400));
  const sellers = souls.filter((s) => s.seller);
  const buyers = souls.filter((s) => !s.seller);
  assert.ok(sellers.length > 160 && sellers.length < 240, `${sellers.length} sellers`);
  assert.ok(buyers.length > sellers.length / 16 && buyers.length < sellers.length / 5, `${buyers.length} buyers`);
  for (const s of sellers) assert.ok(Math.abs(s.z - 0.3) < 1e-9 && s.yaw === 0);
  for (const b of buyers) assert.ok(Math.abs(b.z - 1.7) < 1e-9 && b.yaw === Math.PI && b.action === 'talk');
  assert.deepEqual(counters([{ code: 'prop-atm', x: 0, y: 0, z: 0, yaw: 0 }]), []);
});

/** The market with a crowd that only keeps count. */
function market(
  tier: keyof typeof SHOWN,
  { x = CENTRE.x, z = CENTRE.z + 60, movers = undefined as (() => Mover[]) | undefined, stalls = 0, hour = 12 } = {},
) {
  let n = 0;
  const clock = { hour };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 2, z);
  const crowd = {
    add: (look: { layers: unknown[] }, at = {}) => {
      // The body and the hair come on top of what is worn.
      assert.ok(look.layers.length + 2 <= PARTS, `${look.layers.length} layers`);
      n++;
      return { look, speed: 0, ...at } as never;
    },
    remove: () => n--,
  };
  const stands = (_x: number, _z: number, far: number) => {
    assert.equal(far, COUNTERS);
    return line(stalls).map((s) => ({ ...s, x: x + s.x, z }));
  };
  const bazaar = startBazaar(crowd as never, () => 0, camera, {
    tier,
    hour: () => clock.hour,
    winter: true,
    movers,
    stands,
  });
  bazaar.update(0.1);
  bazaar.update(0.1);
  assert.equal(bazaar.people.length, n);
  return Object.assign(bazaar, { camera, clock });
}

test('there by day when one is near, gone by night, a handful on a weak phone', () => {
  assert.ok(open(7) && open(18.5) && !open(19) && !open(2));
  assert.equal(market('low').people.length, 0); // its square has no stalls
  assert.equal(market('mid').people.length, 40);
  assert.ok(market('high').people.length >= 60);
  assert.equal(market('high', { hour: 22 }).people.length, 0);
  assert.equal(market('high', { x: CENTRE.x + 1000 }).people.length, 0);
  // Far from the square the city's counters alone have people, no more than the tier draws.
  assert.ok(market('high', { x: 0, z: 0, stalls: 20 }).people.length >= 8);
  assert.equal(market('low', { x: 0, z: 0, stalls: 100 }).people.length, 7);
});

test('at closing nobody vanishes in sight', () => {
  const bazaar = market('high', { z: CENTRE.z + 100 }); // south of the stalls, looking at them
  const before = bazaar.people.length;
  bazaar.clock.hour = 22;
  bazaar.update(1);
  const seen = bazaar.people.length;
  assert.ok(seen > 0 && seen < before, `${seen} of ${before} stay in sight`);
  // Turned the other way, the rest go too.
  bazaar.camera.rotation.y = Math.PI;
  bazaar.update(1);
  assert.ok(bazaar.people.length < seen / 4, `${bazaar.people.length} of ${seen}`);
});

test('a seller steps out of the way of a car and comes back', () => {
  let car: Mover[] = [];
  const bazaar = market('high', { movers: () => car });
  const seller = bazaar.people.find((p) => p.speed === 0)!;
  const home = seller.position.clone();
  const yaw = seller.yaw;
  const off = () => Math.hypot(seller.position.x - home.x, seller.position.z - home.z);
  car = [{ x: home.x, y: 0, z: home.z, yaw: 0, halfWidth: 1, halfLength: 2.3, speed: 0 }];
  for (let i = 0; i < 40; i++) bazaar.update(0.1);
  assert.ok(off() > 1, `${off()} m from where the car stands`);
  car = [];
  for (let i = 0; i < 120; i++) bazaar.update(0.1);
  assert.ok(off() < 0.05, `${off()} m`);
  assert.equal(seller.speed, 0);
  assert.equal(seller.yaw, yaw); // facing the counter again
  // A car on its way is heeded before it is there.
  car = [{ x: home.x, y: 0, z: home.z - 9, yaw: 0, halfWidth: 1, halfLength: 2.3, speed: 6 }];
  for (let i = 0; i < 5; i++) bazaar.update(0.1);
  assert.ok(off() > 0.5, `${off()} m before it arrives`);
});
