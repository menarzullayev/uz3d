import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { animal, flock, homesOf, SQUARES, shape, startAnimals, step } from '../../src/people/animals.ts';
import { inCar, type Mover } from '../../src/people/dodge.ts';
import { random } from '../../src/people/looks.ts';

const streets = Array.from({ length: 200 }, (_, i) => ({ id: `w${i}`, width: 6, line: [0, i * 40, 60, i * 40] }));
const walker = (x: number, z: number): Mover => ({ x, y: 0, z, yaw: 0, halfWidth: 0.2, halfLength: 0.2, speed: 0 });

test('some streets have animals, always the same, on the pavement and out of the houses', () => {
  const homes = streets.flatMap((road) => homesOf(road, []));
  assert.deepEqual(
    homes,
    streets.flatMap((road) => homesOf(road, [])),
  );
  assert.deepEqual([...new Set(homes.map((h) => h.kind))].sort(), ['cat', 'dog', 'myna']);
  const lived = new Set(homes.map((h) => h.key.split(' ')[0]));
  assert.ok(lived.size > 40 && lived.size < 100, `${lived.size} of 200`);
  for (const h of homes) {
    const road = streets[Number(h.key.slice(1).split(' ')[0])];
    assert.ok(Math.abs(Math.abs(h.z - road.line[1]) - 4.2) < 1e-6, 'half the road and 1.2 m beside it');
  }
  // A house over the whole street: nothing lives inside it.
  const house = [-10, -10, 70, -10, 70, 9000, -10, 9000];
  assert.deepEqual(
    streets.flatMap((road) => homesOf(road, [house])),
    [],
  );
});

test('a long street has more of them than a short one, wherever its points are', () => {
  const whole = homesOf({ id: 'long', width: 6, line: [0, 0, 1000, 0] }, []);
  assert.ok(whole.length >= 3, `${whole.length} on a kilometre`);
  assert.deepEqual(homesOf({ id: 'long', width: 6, line: [0, 0, 333, 0, 1000, 0] }, []), whole);
});

test('no animal has a street across its beat', () => {
  // With pavements, as the city's streets are.
  const road = { id: 'long', width: 6, line: [0, 0, 1000, 0], lanes: [1, 1] as [number, number] };
  const homes = homesOf(road, [], [road]);
  assert.equal(homes.length, homesOf(road, []).length, 'its own street is beside it, not across');
  const crossing = { id: 'x', width: 6, line: [homes[0].x + 1, -50, homes[0].x + 1, 50] };
  const left = homesOf(road, [], [road, crossing]);
  assert.ok(left.length < homes.length && !left.some((h) => h.key === homes[0].key));
});

test('birds fly up from whoever comes near, and come down when they have gone', () => {
  const rnd = random(1);
  const a = animal(flock(SQUARES[0], 1)[0]);
  const close = [walker(a.x + 1, a.z)];
  for (let t = 0; t < 8; t += 0.05) step(a, 0.05, close, rnd);
  assert.equal(a.state, 'fly', 'still up while somebody stands there');
  assert.equal(a.up, 4);
  for (let t = 0; t < 20 && a.state === 'fly'; t += 0.05) step(a, 0.05, [], rnd);
  assert.notEqual(a.state, 'fly');
  assert.equal(a.up, 0);
  assert.ok(Math.hypot(a.x - a.home.x, a.z - a.home.z) < 2, 'back home');
});

test('a cat goes off along its own street, and is never under a car', () => {
  const rnd = random(2);
  const cat = animal({ key: 'c', kind: 'cat', x: 0, z: 0, dx: 1, dz: 0 });
  for (let t = 0; t < 2; t += 0.05) step(cat, 0.05, [walker(-1, 0)], rnd);
  assert.ok(cat.x > 2, `${cat.x}`);
  assert.ok(Math.abs(cat.z) < 0.5);
  // A car drives straight along where it is.
  const car: Mover = { x: cat.x, y: 0, z: -15, yaw: 0, halfWidth: 0.9, halfLength: 2.3, speed: 10 };
  for (let t = 0; t < 3; t += 0.05) {
    car.z += car.speed * 0.05;
    step(cat, 0.05, [car], rnd);
    assert.ok(!inCar(cat.x, cat.z, [car]), `at ${t}`);
  }
});

test('a cat with nowhere left to go stays on its feet', () => {
  const rnd = random(3);
  const cat = animal({ key: 'c', kind: 'cat', x: 0, z: 0, dx: 1, dz: 0 });
  // Somebody keeps close behind it, to the end of its beat and there.
  for (let t = 0; t < 20; t += 0.05) {
    step(cat, 0.05, [walker(cat.x - 1, 0)], rnd);
    assert.ok(cat.left <= 3, `${cat.left} at ${t}`);
  }
  assert.ok(cat.x > 4, `${cat.x}`);
});

test('the meshes hold those near the camera; birds roost at night', () => {
  // Two hundred streets within a few metres: more animals than the low tier draws.
  const packed = streets.map((road, i) => ({ ...road, line: [0, i / 20, 60, i / 20] }));
  const scene = new THREE.Scene();
  const camera = { position: new THREE.Vector3(40, 2, 0) }; // no square within reach
  let hour = 12;
  const land = {
    version: 1,
    around: () => ({ roads: [], homes: packed, outlines: [], trunks: [] }),
    floor: () => 1,
  };
  const animals = startAnimals(scene, land, camera, {
    tier: 'low',
    hour: () => hour,
    material: () => new THREE.MeshLambertMaterial({ vertexColors: true }),
  });
  const count = (name: string) => (scene.getObjectByName(name) as THREE.InstancedMesh).count;
  const all = () => ['pigeon', 'myna', 'cat', 'dog'].map(count);
  animals.update(0.05);
  assert.deepEqual(all(), [0, 8, 6, 4]);
  camera.position.set(SQUARES[0][0], 2, SQUARES[0][1]);
  animals.update(1.1);
  assert.equal(count('pigeon'), 8, 'the flock of the square');
  hour = 23;
  animals.update(0.05);
  assert.equal(count('pigeon'), 0);
  camera.position.set(1e6, 2, 0);
  animals.update(1.1);
  assert.deepEqual(all(), [0, 0, 0, 0]);
});

test('each kind is one small mesh with the parts its shader moves', () => {
  for (const kind of ['pigeon', 'myna', 'cat', 'dog'] as const) {
    const g = shape(kind);
    assert.ok(g.getAttribute('position').count / 3 < 200, `${kind}: ${g.getAttribute('position').count / 3} triangles`);
    const parts = new Set(g.getAttribute('part').array);
    for (const part of [0, 1, 2, 3]) assert.ok(parts.has(part), `${kind}: ${part}`);
  }
});
