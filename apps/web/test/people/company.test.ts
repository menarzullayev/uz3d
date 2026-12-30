import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { AROUND, bird, FIRST, PASSING, PECK, ROUND, startCompany } from '../../src/people/company.ts';
import type { Crowd, Person } from '../../src/people/crowd.ts';
import { inCar, type Mover } from '../../src/people/dodge.ts';
import { partOf } from '../../src/people/hero.ts';
import { type Look, lookFor } from '../../src/people/looks.ts';
import { frame, PLACES } from '../../src/scene/places.ts';

const { flight, crown, pavement } = AROUND.tower!;

test('the flock rises, flies a round and comes down where it was, without a jump', () => {
  for (let n = 0; n < 16; n++) {
    const home = bird(n, 0, flight);
    assert.ok(!home.flies && home.at.y === 0);
    let before = home.at;
    let highest = 0;
    for (let t = 0; t <= ROUND; t += 1 / 60) {
      const { at, flies } = bird(n, t, flight);
      assert.ok(at.distanceTo(before) < 16 / 60, `bird ${n} at ${t.toFixed(2)} s: ${at.distanceTo(before) * 60} m/s`);
      assert.ok(flies || at.y < 0.02, `bird ${n} hangs in the air with its wings shut at ${t} s`);
      // Not through the crown of the tree it sits beside.
      assert.ok(
        Math.hypot(at.x - crown.x, at.y - crown.y, at.z - crown.z) > crown.r,
        `bird ${n} in the tree at ${t} s`,
      );
      highest = Math.max(highest, at.y);
      before = at;
    }
    assert.ok(highest > 9, `${highest}`);
    const back = bird(n, ROUND + PECK / 2, flight);
    assert.ok(
      !back.flies && back.at.distanceTo(home.at) < 1.7,
      `bird ${n} comes down ${back.at.distanceTo(home.at)} m off`,
    );
  }
});

test('they cross the picture before the tower, on a wide screen and on a phone', () => {
  const place = PLACES.tower;
  const [sin, cos] = [Math.sin(place.car.yaw), Math.cos(place.car.yaw)];
  for (const aspect of [16 / 9, 9 / 19.5]) {
    const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 5000);
    const { eye, aim } = frame(place, 0, aspect);
    camera.position.copy(eye);
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    const seen = (t: number) =>
      Array.from({ length: 16 }, (_, n) => bird(n, t, flight).at).filter(({ x, y, z }) => {
        const p = new THREE.Vector3(place.car.x + x * cos + z * sin, y, place.car.z + z * cos - x * sin).project(
          camera,
        );
        return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1;
      }).length;
    assert.ok(Math.max(seen(2), seen(3), seen(4)) >= 12, `${aspect}: ${[seen(2), seen(3), seen(4)]}`);
  }
});

function stage(tier = 'high', fx: { on: boolean; calm?: boolean } = { on: true }) {
  const people = new Set<Person>();
  const crowd = {
    add: (look: Look) => {
      const p = { look, position: new THREE.Vector3(), yaw: 0, speed: 0, onPhone: false };
      people.add(p);
      return p;
    },
    remove: (p: Person) => void people.delete(p),
  } as unknown as Crowd;
  const born: Record<string, number> = {};
  const { x, z, yaw } = PLACES.tower.car;
  const player = { position: new THREE.Vector3(x, 3, z), yaw };
  const scene = { place: 'tower' as string | undefined, phase: 'living' };
  const services: Record<string, unknown> = {
    scene,
    player,
    ground: () => 3,
    fx: { on: (name: string) => name === 'life' && fx.on, calm: fx.calm ?? false },
    particles: {
      kind: ({ look }: { look: string }) => ({
        emit: (...a: number[]) => {
          born[look] = (born[look] ?? 0) + a[7];
        },
      }),
    },
  };
  const ctx = {
    use: (n: string) => services[n],
    find: (n: string) => services[n],
    stage: { quality: { tier }, camera: new THREE.PerspectiveCamera(), day: { hour: 18.5 } },
  };
  const start = (movers?: () => Mover[]) => startCompany(ctx as never, crowd, { movers });
  const run = (company: ReturnType<typeof start>, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 30) company.update(1 / 30);
  };
  return { people, born, player, scene, fx, start, run };
}

test('a few grown-ups pass on the pavement, a pair first; a weak phone has only the pair', () => {
  assert.ok(PASSING.every(({ kind, seed }) => !lookFor(seed, kind).child));
  for (const [tier, count] of [
    ['high', PASSING.length],
    ['low', 2],
  ] as const) {
    const s = stage(tier);
    const company = s.start();
    const { x, z, yaw } = PLACES.tower.car;
    for (let i = 0; i < 20; i++) {
      s.run(company, 5);
      assert.equal(s.people.size, count);
      for (const p of s.people) {
        const left = (p.position.x - x) * Math.cos(yaw) - (p.position.z - z) * Math.sin(yaw);
        assert.ok(Math.abs(left - pavement) < 0.6, `${left} m to the left`);
        assert.equal(p.position.y, 3);
      }
    }
  }
});

test('the birds wait for the picture to come alive, and rise when the door is opened', () => {
  const s = stage();
  s.scene.phase = 'still';
  const company = s.start();
  s.run(company, 10);
  assert.ok(company.birds.length > 0 && company.birds.every((b) => b.state === 'rest'));
  s.scene.phase = 'living';
  s.run(company, FIRST + 1.5);
  assert.ok(company.birds.every((b) => b.state === 'fly'));
  s.run(company, ROUND);
  assert.ok(company.birds.every((b) => b.state === 'rest'));
  s.scene.phase = 'boarding';
  s.run(company, 1.5);
  assert.ok(company.birds.every((b) => b.state === 'fly'));
});

test('leaves for all, dust not on a weak phone, neither for who asked for less motion', () => {
  const seen = (tier: string, calm = false) => {
    const s = stage(tier, { on: true, calm });
    s.run(s.start(), 3);
    return Object.keys(s.born).sort();
  };
  assert.deepEqual(seen('high'), ['glow', 'petal']);
  assert.deepEqual(seen('low'), ['petal']);
  assert.deepEqual(seen('high', true), []);
});

test('all of it goes with its switch, at any time, and for good once the car has left', () => {
  const s = stage();
  const company = s.start();
  const { x, z } = PLACES.tower.car;
  s.run(company, 4);
  assert.ok(company.birds.length && s.people.size && company.lively(x + 50, z) && !company.lively(x + 500, z));
  s.fx.on = false;
  const born = { ...s.born };
  s.run(company, 2);
  assert.deepEqual([company.birds.length, s.people.size, s.born, company.lively(x, z)], [0, 0, born, false]);
  s.fx.on = true;
  s.run(company, 1);
  assert.ok(company.birds.length && s.people.size);
  s.scene.phase = 'driving';
  s.run(company, 1);
  assert.ok(s.people.size, 'nobody vanishes before the eyes of who sits in the car');
  s.player.position.x += 200;
  s.run(company, 1);
  s.player.position.x -= 200;
  s.run(company, 1);
  assert.deepEqual([company.birds.length, s.people.size], [0, 0]);
});

test('nobody of them is inside a car, wherever it goes and whatever the scene does', () => {
  const s = stage();
  const { x, z, yaw } = PLACES.tower.car;
  // It creeps along the pavement towards the pair.
  const car: Mover = { x, y: 3, z, yaw, halfWidth: 0.87, halfLength: 2.24, speed: 1 };
  const company = s.start(() => [car]);
  s.run(company, 2);
  for (let ahead = -20; ahead < 30; ahead += 1 / 30) {
    car.x = x + pavement * Math.cos(yaw) + ahead * Math.sin(yaw);
    car.z = z - pavement * Math.sin(yaw) + ahead * Math.cos(yaw);
    company.update(1 / 30);
    for (const p of s.people) assert.ok(!inCar(p.position.x, p.position.z, [car]), `${ahead.toFixed(1)} m ahead`);
  }
});

test('what fails takes its birds and passers-by along', (t) => {
  t.mock.method(console, 'error', () => {});
  const s = stage();
  const company = s.start(() => {
    if (s.scene.phase === 'asking') throw new Error('on purpose');
    return [];
  });
  const part = partOf('company', company);
  part.update(0.1);
  assert.ok(s.people.size && company.birds.length);
  s.scene.phase = 'asking';
  part.update(0.1);
  part.update(0.1);
  assert.deepEqual([s.people.size, company.birds.length], [0, 0]);
});
