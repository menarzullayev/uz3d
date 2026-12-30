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
  // Near and far shapes together.
  const count = (name: string) =>
    [name, `${name}-far`].reduce(
      (n, mesh) => n + ((scene.getObjectByName(mesh) as THREE.InstancedMesh)?.count ?? 0),
      0,
    );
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

test('those that another moves are drawn where they are put, no more than there is room for', () => {
  const scene = new THREE.Scene();
  const land = { version: 1, around: () => ({ roads: [], homes: [], outlines: [], trunks: [] }), floor: () => 2 };
  const led = Array.from({ length: 30 }, (_, i) => ({
    ...animal({ key: `led ${i}`, kind: 'pigeon', x: 0, z: 0, dx: 0, dz: 1 }),
    x: i,
    up: 5,
  }));
  const camera = { position: new THREE.Vector3(0, 2, 0) };
  const material = () => new THREE.MeshLambertMaterial({ vertexColors: true });
  // Somebody stands right by: birds of their own would fly off.
  const movers = () => [walker(3, 0)];
  const animals = startAnimals(scene, land, camera, { tier: 'low', hour: () => 12, material, movers, led });
  animals.update(0.1);
  const mesh = scene.getObjectByName('pigeon') as THREE.InstancedMesh;
  assert.equal(mesh.count, 24);
  const at = new THREE.Vector3().setFromMatrixPosition(
    new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, 3 * 16),
  );
  assert.deepEqual(at.toArray(), [3, 7, 0]);
  assert.ok(led.every((a, i) => a.x === i && a.state === 'rest'));
});

const triangles = (g: THREE.BufferGeometry) => (g.index ?? g.getAttribute('position')).count / 3;

test('each shape has the parts its shader moves; the beasts stand on the ground and face forward', () => {
  for (const kind of ['pigeon', 'myna', 'cat', 'dog'] as const) {
    const parts = new Set(shape(kind).getAttribute('part').array);
    for (const part of [0, 1, 2, 3]) assert.ok(parts.has(part), `${kind}: ${part}`);
  }
  for (const kind of ['cat', 'dog'] as const) {
    const [near, far] = [shape(kind), shape(kind, true)];
    assert.ok(triangles(near) >= 300 && triangles(near) <= 500, `${kind}: ${triangles(near)}`);
    assert.ok(triangles(far) >= 80 && triangles(far) <= 140, `${kind} far off: ${triangles(far)}`);
    for (const g of [near, far]) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      assert.ok(min.y > -0.01 && min.y < 0.02, `${kind}: paws at ${min.y}`);
      assert.ok(max.z > -min.z * 0.8, `${kind}: the head is ahead`);
      assert.ok(g.getAttribute('normal').array.every(Number.isFinite));
      // Faces outwards: the volume the triangles close off is positive.
      const p = g.getAttribute('position');
      const [u, v, w] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      let volume = 0;
      for (let i = 0; i < g.index!.count; i += 3) {
        u.fromBufferAttribute(p, g.index!.getX(i));
        v.fromBufferAttribute(p, g.index!.getX(i + 1));
        w.fromBufferAttribute(p, g.index!.getX(i + 2));
        volume += u.dot(v.cross(w)) / 6;
      }
      assert.ok(volume > 0.002, `${kind}: ${volume}`);
    }
  }
});

test('a dog far off is drawn with the far shape', () => {
  const scene = new THREE.Scene();
  const camera = { position: new THREE.Vector3(1000, 2, 0) };
  const road = { id: 'w', width: 6, line: [1000, 30, 1600, 30] };
  const land = { version: 1, around: () => ({ roads: [], homes: [road], outlines: [], trunks: [] }), floor: () => 0 };
  const material = () => new THREE.MeshLambertMaterial({ vertexColors: true });
  const animals = startAnimals(scene, land, camera, { tier: 'high', hour: () => 12, material });
  animals.update(0.05);
  const count = (name: string) => (scene.getObjectByName(name) as THREE.InstancedMesh).count;
  for (const kind of ['cat', 'dog'])
    for (const name of [kind, `${kind}-far`])
      assert.ok((scene.getObjectByName(name) as THREE.InstancedMesh).instanceColor);
  assert.ok(count('cat-far') + count('dog-far') > 0, 'some are beyond 25 m');
  for (const kind of ['cat', 'dog']) {
    const near = scene.getObjectByName(kind) as THREE.InstancedMesh;
    for (let i = 0; i < near.count; i++) {
      const e = near.instanceMatrix.array;
      assert.ok(Math.hypot(e[i * 16 + 12] - 1000, e[i * 16 + 14]) <= 26, `${kind}: a near shape far off`);
    }
  }
  // Beside one of them, it has the near shape.
  const beast = homesOf(road, []).find((h) => h.kind !== 'myna')!;
  camera.position.set(beast.x + 3, 2, beast.z);
  animals.update(1.1);
  assert.ok(count(beast.kind) >= 1, `${beast.kind} beside the camera`);
});
