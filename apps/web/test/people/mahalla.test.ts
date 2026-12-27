import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { at, clear, company, open, spotOf, startMahalla } from '../../src/people/mahalla.ts';

const street = (id: string) => ({ id, width: 5, line: [0, 0, 60, 0, 120, 0] });
const empty = { roads: [], homes: [], outlines: [], trunks: [] };
/** The first street that has a spot of this kind. */
function with_(kind: 'choyxona' | 'tandir' | 'toy') {
  for (let i = 0; ; i++) {
    const s = spotOf(street(`w${i}`));
    if (s?.kind === kind) return { road: street(`w${i}`), spot: s };
  }
}

test('a street has its spot behind the pavement, facing it, the same for everybody', () => {
  const { road, spot } = with_('choyxona');
  assert.deepEqual(spotOf(road), spot);
  assert.ok(Math.abs(Math.abs(spot.z) - 7) < 1e-9, `${spot.z}`);
  assert.ok(spot.x > 30 && spot.x < 90);
  // A step towards where it faces is a step towards the street.
  assert.ok(Math.abs(at(spot, 0, 1)[1]) < 7);
  assert.equal(spotOf({ ...road, line: [0, 0, 30, 0] }), undefined);
  const share = Array.from({ length: 200 }, (_, i) => spotOf(street(`s${i}`))).filter(Boolean).length;
  assert.ok(share > 110 && share < 170, `${share} of 200`);
});

test('no spot in a building, on a road or round a tree', () => {
  const { road, spot } = with_('tandir');
  const all = { ...empty, roads: [road] };
  assert.ok(clear(spot, all));
  const wall = [spot.x - 1, spot.z - 1, spot.x + 1, spot.z - 1, spot.x + 1, spot.z + 1, spot.x - 1, spot.z + 1];
  assert.ok(!clear(spot, { ...all, outlines: [wall] }));
  assert.ok(!clear(spot, { ...all, trunks: [spot.x + 1, spot.z] }));
  const lane = { id: 'lane', width: 4, line: [spot.x, spot.z - 20, spot.x, spot.z + 20] };
  assert.ok(!clear(spot, { ...all, roads: [road, lane] }));
  // Two metres from the table's end: room beside a footway, but the pavement of a street.
  const near = { ...lane, line: lane.line.map((v, i) => (i % 2 ? v : v + 5)) };
  assert.ok(clear(spot, { ...all, roads: [road, near] }));
  assert.ok(!clear(spot, { ...all, roads: [road, { ...near, lanes: [1, 1] }] }));
});

test('who sits has the bench under them and the table in front', () => {
  const { spot } = with_('choyxona');
  const people = company(spot);
  assert.ok(people.length >= 3 && people.length <= 5);
  for (const p of people.filter((q) => q.action === 'sit')) {
    const hips = [p.x - 0.33 * Math.sin(p.yaw), p.z - 0.33 * Math.cos(p.yaw)];
    // Benches lie 0.78 m from the middle of the table; feet are nearer to it than the hips.
    assert.ok(Math.abs(Math.abs(hips[1] - spot.z) - 0.78) < 1e-9, `${hips}`);
    assert.ok(Math.abs(p.z - spot.z) < Math.abs(hips[1] - spot.z));
  }
  assert.equal(company(with_('tandir').spot)[0].action, 'door');
});

test('tea from morning to night, bread mornings and evenings', () => {
  assert.deepEqual(
    [6, 7, 21, 22].map((h) => open('choyxona', h)),
    [false, true, true, false],
  );
  assert.deepEqual(
    [5, 6, 11, 16, 19].map((h) => open('tandir', h)),
    [false, true, false, true, false],
  );
});

test('furniture stays, people come and go with the hour and the distance', () => {
  const { road, spot } = with_('choyxona');
  const land = { version: 1, around: () => ({ ...empty, roads: [road], homes: [road] }), floor: () => 0 };
  const scene = new THREE.Scene();
  const people = new Set<object>();
  const crowd = {
    add: (_: unknown, p: object) => {
      people.add(p);
      return p as never;
    },
    remove: (p: object) => void people.delete(p),
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(spot.x, 2, spot.z);
  const hour = 12;
  const mahalla = startMahalla(scene, crowd, land, camera, {
    tier: 'low',
    hour: () => hour,
  });
  mahalla.update(1);
  const drawn = () => (scene.children as THREE.InstancedMesh[]).reduce((n, m) => n + m.count, 0);
  assert.equal(drawn(), 1);
  assert.equal(people.size, company(spot).length);
  camera.position.x += 100;
  mahalla.update(1);
  assert.deepEqual([drawn(), people.size], [1, 0]);
  const boxes: unknown[] = [];
  mahalla.boxes((b) => boxes.push(b), spot.x + 1, spot.z);
  assert.equal(boxes.length, 1);
});

test('spots are looked over a few at a time, the nearest first; the tray of bread is solid too', () => {
  const streets = Array.from({ length: 30 }, (_, i) => {
    const z = i * 8 - 120;
    return { id: `w${i}`, width: 2, line: [-60, z, 60, z] };
  });
  const land = { version: 1, around: () => ({ ...empty, homes: streets }), floor: () => 0 };
  const scene = new THREE.Scene();
  const crowd = { add: (_: unknown, p: object) => p as never, remove: () => {} };
  const mahalla = startMahalla(scene, crowd, land, new THREE.PerspectiveCamera(), { tier: 'low' });
  const drawn = () => (scene.children as THREE.InstancedMesh[]).reduce((n, m) => n + m.count, 0);
  const all = streets.flatMap((r) => spotOf(r) ?? []);
  mahalla.update(1);
  assert.equal(drawn(), 4);
  for (let i = 0; i < 10; i++) mahalla.update(1);
  assert.equal(drawn(), all.length);
  // New tiles: the furniture stays while it is being looked over again.
  land.version = 2;
  mahalla.update(1);
  assert.equal(drawn(), all.length);
  const bakery = all.find((q) => q.kind === 'tandir')!;
  const boxes: { x: number; z: number }[] = [];
  mahalla.boxes((b) => boxes.push(b), bakery.x, bakery.z);
  const [tx, tz] = at(bakery, -1, 0.15);
  assert.ok(boxes.some((b) => b.x === tx && b.z === tz));
});

test('a table comes to life as one walks up to it, and does not empty under one’s eyes', () => {
  const { road, spot } = with_('choyxona');
  const land = { version: 1, around: () => ({ ...empty, roads: [road], homes: [road] }), floor: () => 0 };
  const people = new Set<object>();
  const crowd = {
    add: (_: unknown, p: object) => {
      people.add(p);
      return p as never;
    },
    remove: (p: object) => void people.delete(p),
  };
  const camera = new THREE.PerspectiveCamera();
  const stand = (away: number) => {
    camera.position.set(spot.x, 2, spot.z + away);
    camera.lookAt(spot.x, 1, spot.z);
  };
  let hour = 12;
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, { tier: 'low', hour: () => hour });
  stand(90);
  mahalla.update(1);
  assert.equal(people.size, 0);
  // In sight all the way.
  stand(55);
  mahalla.update(1);
  assert.equal(people.size, company(spot).length);
  stand(30);
  hour = 23;
  mahalla.update(1);
  assert.equal(people.size, company(spot).length, 'closing time, but one is looking');
  camera.lookAt(spot.x, 1, spot.z + 100);
  mahalla.update(1);
  assert.equal(people.size, 0);
});

test('a wedding is an evening thing: two dance, the rest look on, and all of it on its own ground', () => {
  const { road, spot } = with_('toy');
  assert.deepEqual(
    [16, 17, 21, 22].map((h) => open('toy', h)),
    [false, true, true, false],
  );
  for (const winter of [false, true]) {
    const people = company(spot, winter);
    assert.equal(people.filter((p) => p.action === 'dance').length, 2);
    assert.equal(people.length, 10);
    for (const p of people) assert.ok(Math.hypot(p.x - spot.x, p.z - spot.z) < Math.hypot(3, 2.2), `${p.x} ${p.z}`);
  }
  assert.ok(clear(spot, { ...empty, roads: [road] }));
  // Nor does a tree where a pole of the flags would stand.
  const [px, pz] = at(spot, 2.9, 2.1);
  assert.ok(!clear(spot, { ...empty, roads: [road], trunks: [px, pz] }));
  // A house whose front reaches into the back of it leaves no room.
  const house = [at(spot, -4, -2), at(spot, 4, -2), at(spot, 4, -8), at(spot, -4, -8)].flat();
  assert.ok(!clear(spot, { ...empty, roads: [road], outlines: [house] }));
});
