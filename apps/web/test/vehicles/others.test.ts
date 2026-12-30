// Who of the others is drawn as a car, where, and with which lamps.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag, MAX_SEEN } from '@uz3d/core';
import { rideOf } from '@uz3d/core/physics';
import { plateFor } from '@uz3d/core/physics/plates';
import * as THREE from 'three';
import type { Ctx } from '../../src/engine/feature.ts';
import { damageLevel, type Fleet, LampBit } from '../../src/vehicles/fleet.ts';
import { drawOthers } from '../../src/vehicles/others.ts';
import { solidCars } from '../../src/vehicles/solid.ts';

const car = (id: number, kind: string, model: string, x: number, flags = 0) => ({
  id,
  x,
  y: 1,
  z: 0,
  yaw: 0,
  speed: 0,
  flags,
  look: { id, name: '', kind, model },
});

test('people and strangers are left out, cars stand on their wheels, lamps follow the flags', () => {
  let drawn: Parameters<Fleet['guests']>[0] = [];
  const scene = new THREE.Scene(),
    player = { onFoot: true, flags: 0, position: new THREE.Vector3() };
  const solid = solidCars({ count: 0, matrices: new Float32Array(0) }, new Float32Array(0));
  let others = [
    car(1, 'player', 'car-damas', 10, Flag.Brake | Flag.Left),
    car(2, 'player', 'car-damas', 20, Flag.OnFoot),
    car(3, 'walker', 'car-damas', 30),
    car(4, 'traffic', 'car-unheard-of', 40),
    car(5, 'parked', 'car-cobalt', 0.5),
    car(6, 'parked', 'bus-man', 60),
  ];
  Object.assign(others[5].look, { damage: 2 });
  const info = { length: 4, width: 1.8, height: 1.5, wheelRadius: 0.3 };
  const fleet = {
    info: { damas: info, cobalt: info, man: info },
    own: (out: THREE.Matrix4) => {
      out.identity();
      return 'cobalt';
    },
    guests: (list: Parameters<Fleet['guests']>[0]) => {
      drawn = list;
    },
    kindOf: () => 'damas',
    lamps: () => {},
  };
  const day = { dark: { value: 0 } };
  // One painted car of the small city, 30 m away.
  const painted = new Float32Array(new THREE.Matrix4().makeTranslation(30, 0, 0).elements);
  const ctx = {
    stage: { scene, day, camera: { position: new THREE.Vector3() }, quality: { far: 500, tier: 'low' } },
    params: new URLSearchParams(),
    find: (name: string) =>
      name === 'player' ? player : name === 'link' ? { state, others: () => others } : undefined,
    use: (name: string) => (name === 'now' ? () => 0 : { cars: { count: 1, matrices: painted } }),
    on: () => () => {},
  };
  let state = 'in';
  const update = drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid);
  update(0.016);
  // 2 is a person, 3 a walker, 4 an unknown model, 5 the car this player left and draws itself.
  assert.deepEqual(
    drawn.map((d) => [d.kind, d.at.elements[12]]),
    [
      ['damas', 10],
      ['man', 60],
    ],
  );
  assert.ok(Math.abs(drawn[0].at.elements[13] - (1 - rideOf('damas'))) < 1e-9);
  // How battered the server says a car is goes on to the drawing.
  assert.deepEqual(
    drawn.map((d) => d.damage),
    [undefined, 2],
  );
  // Of the two drawn, the near one can be driven into.
  assert.equal(solid.matrices[12], 10);
  assert.equal(solid.matrices[28], 1e9);
  const lamps = scene.children[0] as THREE.InstancedMesh;
  // Two brake lamps and, while the indicator blinks on, one amber lamp at each end.
  assert.equal(lamps.count, 4);
  others = [];
  player.onFoot = false;
  player.flags = Flag.Lights;
  update(0.016);
  assert.equal(drawn.length, 0);
  // the head lamps are the car's own, lit by its shader
  assert.equal(lamps.count, 2, 'own tail lamps');
  // A bus with both indicators on stands at a stop: its two doors open (four boxes each) and nothing blinks.
  player.flags = 0;
  others = [car(9, 'traffic', 'bus-man', 10, Flag.Left | Flag.Right)];
  update(0.4);
  assert.equal(lamps.count, 8);
  const leaf = (n: number) => {
    const m = new THREE.Matrix4();
    lamps.getMatrixAt(n, m);
    return [m.elements[12] - 10, m.elements[14]];
  };
  const half = leaf(2);
  update(0.4);
  const open = leaf(2);
  assert.ok(open[0] < -0.9, 'on the right side');
  assert.ok(open[1] < half[1], 'the rear leaf slides on to the rear');
  others = [car(9, 'traffic', 'bus-man', 10)];
  update(0.4);
  assert.equal(lamps.count, 8, 'still closing');
  update(0.5);
  assert.equal(lamps.count, 0);
  // A player's bus with both on has its hazard lights on: no door opens, and the indicators are drawn.
  others = [car(9, 'player', 'bus-man', 10, Flag.Left | Flag.Right)];
  update(2);
  assert.equal(lamps.count, 4, 'no door leaves, an indicator at each corner');
  player.flags = Flag.Lights;
  // In the small flat city a car stands on the ground, whatever height the server has for it.
  ctx.params.set('world', 'prototype');
  others = [car(7, 'traffic', 'car-damas', 10)];
  drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid)(0.016);
  assert.equal(drawn[0].at.elements[13], 0);

  // Night: the traffic drives with its lamps on and lights the road, a parked car stays dark.
  day.dark.value = 1;
  player.flags = 0;
  others = [car(7, 'traffic', 'car-damas', 10), car(8, 'parked', 'car-damas', 20)];
  const night = new THREE.Scene();
  ctx.stage.scene = night;
  const dusk = drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid);
  dusk(0.016);
  const [lit, patches] = night.children as THREE.InstancedMesh[];
  assert.equal(lit.count, 2, 'tail lamps only: the head lamps are lit by the shader');
  assert.equal(patches.count, 1);
  // What the mirror is told of: both cars, the traffic with its lamps on.
  const behind = () => dusk.cars().map((c) => [c.at.elements[12], c.width, c.lamps]);
  assert.deepEqual(behind(), [
    [10, 1.8, true],
    [20, 1.8, false],
  ]);
  // The player's own lamps: without a real light, a patch too.
  player.flags = Flag.Lights;
  dusk(0.016);
  assert.equal(lit.count, 4);
  assert.equal(patches.count, 2);
  // Alone, the painted cars are the traffic.
  state = 'out';
  others = [];
  player.flags = 0;
  dusk(0.016);
  assert.equal(lit.count, 2);
  assert.equal(patches.count, 1);
  assert.deepEqual(behind(), [[30, 1.8, true]]);
});

test('a model that draws its own rear lamps gets their bits and no boxes behind', () => {
  let own = 0,
    drawn: Parameters<Fleet['guests']>[0] = [];
  const info = { length: 4, width: 1.8, height: 1.5, wheelRadius: 0.3, lamps: true };
  const fleet = {
    info: { cobalt: info },
    own: (out: THREE.Matrix4) => {
      out.identity();
      return 'cobalt';
    },
    guests: (list: Parameters<Fleet['guests']>[0]) => {
      drawn = list;
    },
    lamps: (bits: number) => {
      own = bits;
    },
  };
  const scene = new THREE.Scene(),
    player = { onFoot: false, flags: Flag.Lights | Flag.Brake | Flag.Right, position: new THREE.Vector3() };
  const others = [car(1, 'player', 'car-cobalt', 10, Flag.Left)];
  const ctx = {
    stage: {
      scene,
      day: { dark: { value: 0 } },
      camera: { position: new THREE.Vector3() },
      quality: { far: 500, tier: 'low' },
    },
    params: new URLSearchParams(),
    find: (name: string) =>
      name === 'player' ? player : name === 'link' ? { state: 'in', others: () => others } : undefined,
    use: () => () => 0,
    on: () => () => {},
  };
  const solid = solidCars({ count: 0, matrices: new Float32Array(0) }, new Float32Array(0));
  drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid)(0.016);
  assert.equal(own, LampBit.Tail | LampBit.Stop | LampBit.Right);
  assert.equal(drawn[0].bits, LampBit.Left);
  // Only each car's indicator in front: the lamps themselves are the model's, lit by its shader.
  assert.equal((scene.children[0] as THREE.InstancedMesh).count, 2);
});

test("the own number is the welcome's when it tells one, else it follows from the id", () => {
  const plates: (string | undefined)[] = [],
    heard: ((m: { plate?: string }) => void)[] = [];
  let placed = () => {};
  const link = {
    id: 5 as number | undefined,
    state: 'in',
    others: () => [],
    on: (type: string, f: (m: { plate?: string }) => void) => {
      assert.equal(type, 'welcome');
      heard.push(f);
      return () => {};
    },
  };
  const fleet = {
    info: {},
    own: () => undefined,
    guests() {},
    lamps() {},
    plate: (text?: string) => plates.push(text),
  };
  const ctx = {
    stage: {
      scene: new THREE.Scene(),
      day: { dark: { value: 0 } },
      camera: { position: new THREE.Vector3() },
      quality: { far: 500, tier: 'low' },
    },
    params: new URLSearchParams(),
    find: (name: string) => (name === 'link' ? link : undefined),
    use: (name: string) => (name === 'link' ? link : { cars: { count: 0, matrices: new Float32Array(0) } }),
    on: (name: string, f: () => void) => {
      assert.equal(name, 'net:place');
      placed = f;
      return () => {};
    },
  };
  const solid = solidCars({ count: 0, matrices: new Float32Array(0) }, new Float32Array(0));
  const update = drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid);
  // As the line does it: the place is told first, then the listeners of the welcome are called.
  const welcome = (plate?: string) => {
    placed();
    for (const f of heard) f({ plate });
    update(0.016);
  };
  welcome('01 A 123 BC');
  welcome('01 A 123 BC'); // the line was lost and found again: heard once, told once more
  assert.equal(heard.length, 1);
  welcome();
  welcome('not a number');
  assert.deepEqual(plates, ['01 A 123 BC', '01 A 123 BC', plateFor(5), plateFor(5)]);
});

test('the worst side says how battered the others see a car', () => {
  assert.deepEqual(
    [0, 0.04, 0.2, 0.5, 1].map((worst) => damageLevel([0, worst, 0, 0])),
    [0, 0, 1, 2, 3],
  );
});

test("a replay's cars are drawn, and only the live ones can be run into", () => {
  let drawn: Parameters<Fleet['guests']>[0] = [];
  let hard: { id: number }[] = [];
  const info = { length: 4, width: 2, height: 1.5, lamps: true, wheelRadius: 0.3 };
  const fleet = {
    info: { damas: info },
    own: () => undefined,
    guests: (list: Parameters<Fleet['guests']>[0]) => {
      drawn = list;
    },
    lamps: () => {},
  };
  const ctx = {
    stage: {
      scene: new THREE.Scene(),
      day: { dark: { value: 0 } },
      camera: { position: new THREE.Vector3() },
      quality: { far: 500, tier: 'low' },
    },
    params: new URLSearchParams(),
    find: (name: string) =>
      name === 'link' ? { state: 'in', others: () => [car(1, 'player', 'car-damas', 10, 0)] } : undefined,
    use: () => () => 0,
    on: () => () => {},
  };
  const solid = { connected: (list: { id: number }[]) => (hard = list), alone: () => {} };
  const film = { shown: { others: [car(9, 'player', 'car-damas', 70, 0)] } };
  drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid as never, film as never)(0.016);
  assert.deepEqual([drawn.map((d) => d.at.elements[12]), hard.map((h) => h.id)], [[70], [1]]);
});

test('a street car past what can be drawn cannot be run into', () => {
  const solid = solidCars({ count: 0, matrices: new Float32Array(0) }, new Float32Array(0));
  const info = { length: 4, width: 1.8, height: 1.5, wheelRadius: 0.3 };
  const fleet = { info: { damas: info }, own: () => undefined, guests: () => {}, lamps: () => {} };
  const ctx = {
    stage: {
      scene: new THREE.Scene(),
      day: { dark: { value: 0 } },
      camera: { position: new THREE.Vector3() },
      quality: { far: 500, tier: 'low' },
    },
    params: new URLSearchParams(),
    find: () => undefined,
    use: () => () => 0,
    on: () => () => {},
  };
  // as many as are drawn, far off, and one more beside the player
  const street = Array.from({ length: MAX_SEEN + 1 }, (_, i) =>
    car(i + 1, 'traffic', 'car-damas', i < MAX_SEEN ? 500 : 5),
  );
  drawOthers(ctx as unknown as Ctx, fleet as unknown as Fleet, solid, undefined, () => street as never)(0.016);
  assert.equal(solid.matrices[12], 1e9);
});
