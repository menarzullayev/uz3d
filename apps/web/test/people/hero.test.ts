import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import type { Crowd, Person } from '../../src/people/crowd.ts';
import { besideDoor, boarding, doorAt, leaning, NEWCOMER, partOf, sized, startHero } from '../../src/people/hero.ts';
import type { Look } from '../../src/people/looks.ts';
import { along, createRig, joints, type Pose, placed } from '../../src/people/rig.ts';

const mirrored = (side: number[][]) => side.map(([x, y, z]) => [-x, y, z]);
/** The joints of people-7's man and woman. */
const skeleton = (middle: number[][], arm: number[][], leg: number[][]) =>
  [[0, 0, 0], [0, 0, 0], ...middle, ...arm, ...mirrored(arm), ...leg, ...mirrored(leg)].map(
    ([x, y, z]) => new THREE.Vector3(x, y, z),
  );
const BODIES = {
  m: skeleton(
    [
      [0, 0.897, -0.009],
      [0, 0.985, -0.034],
      [0, 1.056, -0.02],
      [0, 1.45, 0.01],
      [0, 1.544, 0.047],
    ],
    [
      [0.022, 1.377, 0.02],
      [0.183, 1.348, 0.016],
      [0.429, 1.35, 0.009],
      [0.682, 1.35, 0.036],
    ],
    [
      [0.107, 0.897, -0.009],
      [0.141, 0.482, 0.005],
      [0.164, 0.07, -0.054],
    ],
  ),
  f: skeleton(
    [
      [0, 0.786, 0.017],
      [0, 0.865, -0.022],
      [0, 0.927, 0],
      [0, 1.299, -0.001],
      [0, 1.404, 0.04],
    ],
    [
      [0.022, 1.234, 0.019],
      [0.148, 1.219, 0.02],
      [0.372, 1.221, 0.003],
      [0.573, 1.22, 0.036],
    ],
    [
      [0.094, 0.786, 0.017],
      [0.123, 0.428, 0.029],
      [0.144, 0.067, -0.022],
    ],
  ),
};
const [HAND, FOOT] = [
  { L: 10, R: 14 },
  { L: 17, R: 20 },
];
const CARS = (['cobalt', 'matiz', 'damas', 'malibu', 'songplus'] as const).map((name) => {
  const [length, width] = VEHICLES[name].size;
  return { name, length, width };
});
/** Every sixtieth of a second of boarding, by either body into every car. */
function each(
  f: (t: number, at: (bone: number) => THREE.Vector3, p: Pose, what: string, tall: number) => void,
  car = CARS,
) {
  for (const [body, head] of Object.entries(BODIES))
    for (const one of car) {
      const rig = createRig(head);
      const tall = head[2].y / 0.897;
      const { x, z } = besideDoor(one, doorAt(one, 0));
      const from = placed(sized(leaning(3), tall), x, z, 90);
      for (let i = 0; i <= 132; i++) {
        const t = i / 60;
        const p = boarding(from, t, doorAt(one, t), one, tall);
        const m = rig.pose(p);
        f(t, (bone) => head[bone].clone().applyMatrix4(m[bone]), p, `${body} ${one.name} ${t.toFixed(2)} s`, tall);
      }
    }
}

test('the joints are read off the frames of the clips, wherever these lie in the file', () => {
  for (const abreast of [1, 2]) {
    const rig = createRig(BODIES.m);
    const car = CARS[0];
    const from = placed(leaning(0), 1, -0.5, 90);
    // Every joint turns in them, the wrists too.
    const frames = Array.from({ length: 300 }, (_, i) => {
      const p = i < 200 ? boarding(from, i / 90, doorAt(car, i / 90), car) : leaning((i - 200) / 6);
      const grip = [(i * 7) % 50, ((i * 11) % 60) - 30, 0.4];
      return rig.pose({ ...p, gripL: grip, gripR: grip }).map((m) => m.clone());
    });
    const texels = new Uint16Array((frames.length / abreast) * 64 * abreast * 4);
    for (const [row, frame] of frames.entries())
      for (const [bone, { elements: e }] of frame.entries())
        for (let i = 0; i < 12; i++)
          texels[(Math.floor(row / abreast) * 64 * abreast + (row % abreast) * 64 + bone * 3) * 4 + i] =
            THREE.DataUtils.toHalfFloat(e[(i % 4) * 4 + Math.floor(i / 4)]);
    const clips = { m_getin: { start: 0, frames: 300, speed: 0 }, f_getin: { start: 0, frames: 0, speed: 0 } };
    const found = joints({ anim: texels.buffer, width: 64 * abreast, clips: clips as never }, 'm');
    // The hips hang on nothing, and the collar bones do not turn in these poses.
    for (const [bone, at] of BODIES.m.entries())
      if (bone > 2 && bone !== 7 && bone !== 11)
        assert.ok(found[bone].distanceTo(at) < 0.006, `joint ${bone}: ${found[bone].distanceTo(at)} m off`);
  }
});

test('hands and feet come to where the pose says, and no limb grows', () => {
  const head = BODIES.m;
  const m = createRig(head).pose(leaning(1));
  const p = leaning(1);
  const at = (bone: number, joint = bone) => head[joint].clone().applyMatrix4(m[bone]);
  for (const s of ['L', 'R'] as const) {
    assert.ok(at(HAND[s]).distanceTo(new THREE.Vector3(...p[`hand${s}`])) < 1e-3, `hand ${s}`);
    assert.ok(at(FOOT[s]).distanceTo(new THREE.Vector3(...p[`foot${s}`])) < 1e-3, `foot ${s}`);
    // The bones stay together: a joint is at the same place for both that meet in it.
    for (const tip of [HAND[s], FOOT[s]])
      for (const bone of [tip, tip - 1]) assert.ok(at(bone).distanceTo(at(bone - 1, bone)) < 1e-4, `joint ${bone}`);
  }
});

test('the hero leans on the car, looks at the phone and up again, and never jumps', () => {
  const [looks, nods] = [new Set<string>(), [] as number[]];
  let before = createRig(BODIES.m)
    .pose(leaning(0))
    .map((m) => m.clone());
  for (let i = 1; i < 60 * 40; i++) {
    const p = leaning(i / 60);
    nods.push(p.head[1]);
    looks.add(p.head[0] < -35 ? 'ahead' : p.head[0] > 25 ? 'to the camera' : 'at the phone');
    const now = createRig(BODIES.m).pose(p);
    for (const [bone, m] of now.entries()) {
      const [a, b] = [m, before[bone]].map((one) => BODIES.m[bone].clone().applyMatrix4(one));
      assert.ok(a.distanceTo(b) < 0.02, `bone ${bone} jumps ${a.distanceTo(b).toFixed(3)} m at ${i / 60} s`);
    }
    before = now.map((m) => m.clone());
  }
  assert.equal(looks.size, 3);
  assert.ok(Math.max(...nods) > 20 && Math.min(...nods) < 0);
});

test('getting in keeps the time of the door: the hand on it as it opens, seated from 1.6 s, all inside when it is shut', () => {
  each((t, at, p, what, tall) => {
    const car = CARS.find(({ name }) => what.includes(name))!;
    const side = car.width / 2;
    const hips = at(2);
    if (t >= 0.2 && t <= 0.48) {
      const off = at(HAND.R).distanceTo(doorAt(car, t).handle as THREE.Vector3);
      assert.ok(off < 0.07, `${what}: the hand is ${off.toFixed(2)} m from the handle`);
    }
    // Nobody goes through a door that is not open yet.
    if (t < 0.9)
      for (const bone of [2, 4, 6, 16, 17, 19, 20]) assert.ok(at(bone).x > side - 0.12, `${what}: bone ${bone}`);
    if (t < 1.1) assert.ok(hips.y > 0.74 * tall, `${what}: sits too early`);
    if (t >= 1.6)
      assert.ok(hips.distanceTo(new THREE.Vector3(...p.hips)) < 1e-3 && hips.y < 0.55, `${what}: not seated`);
    // The fingers end 0.19 m past the wrist.
    if (t >= 2.1)
      for (let bone = 2; bone < 21; bone++)
        assert.ok(at(bone).x < side - (bone === HAND.L ? 0.1 : 0.04), `${what}: bone ${bone} is out at ${at(bone).x}`);
  });
});

test('the door opens past the hero, not through them', () => {
  // The Cobalt's own door: its handle, and its edge 0.17 m behind that.
  const car = CARS[0];
  for (const [body, head] of Object.entries(BODIES)) {
    const rig = createRig(head);
    const tall = head[2].y / 0.897;
    const door = (t: number) => {
      const { hinge, handle } = doorAt(car, t);
      const open = Math.atan2(handle.x - hinge.x, hinge.z - handle.z);
      const [sin, cos] = [Math.sin(open), Math.cos(open)];
      return {
        hinge: { x: 0.8, z: 0.92 },
        handle: { x: 0.8 + 0.91 * sin, y: 0.86, z: 0.92 - 0.91 * cos },
        edge: [0.8 + 1.08 * sin, 0.92 - 1.08 * cos],
      };
    };
    const { x, z } = besideDoor(car, door(0));
    const from = placed(sized(leaning(3), tall), x, z, 90);
    for (let t = 0; t < 1; t += 1 / 60) {
      const m = rig.pose(boarding(from, t, door(t), car, tall));
      const [ex, ez] = door(t).edge;
      // The trunk is a hand and a half deep, a shoulder half of that.
      for (const [bone, room] of [
        [2, 0.15],
        [4, 0.15],
        [12, 0.08],
        [18, 0.08],
      ]) {
        const at = head[bone].clone().applyMatrix4(m[bone]);
        const off = Math.hypot(at.x - ex, at.z - ez);
        assert.ok(
          off > room,
          `${body} ${t.toFixed(2)} s: the edge is ${off.toFixed(2)} m from the middle of bone ${bone}`,
        );
      }
    }
  }
});

test('no arm goes through the open door', () => {
  each((t, at, _, what) => {
    // Before that the hand is on the outer handle, the hero behind the edge.
    if (t < 0.6 || t > 2) return;
    const { hinge, handle } = doorAt(CARS.find(({ name }) => what.includes(name))!, t);
    const back = Math.hypot(handle.x - hinge.x, handle.z - hinge.z);
    const [dx, dz] = [(handle.x - hinge.x) / back, (handle.z - hinge.z) / back];
    /** Along the door from its hinge, and how far off its outer side. */
    const on = ({ x, z }: THREE.Vector3) => [
      (x - hinge.x) * dx + (z - hinge.z) * dz,
      (z - hinge.z) * dx - (x - hinge.x) * dz,
    ];
    for (const s of ['L', 'R'] as const)
      for (const bone of [HAND[s] - 1, HAND[s]]) {
        const [[a, p], [b, q]] = [on(at(bone - 1)), on(at(bone))];
        if (p * q >= 0) continue;
        const through = a + ((b - a) * p) / (p - q);
        assert.ok(
          through < 0 || through > back + 0.1,
          `${what}: bone ${bone} crosses it ${through.toFixed(2)} m from the hinge`,
        );
      }
  });
});

test('no foot goes into the ground or slides while it carries the hero', () => {
  let [last, was]: [THREE.Vector3[], number] = [[], 0];
  each((t, at, _, what, tall) => {
    const low = 0.076 * tall;
    const feet = [at(FOOT.L), at(FOOT.R)];
    if (t < was) last = [];
    for (const [i, foot] of feet.entries()) {
      assert.ok(foot.y > 0.06, `${what}: foot ${i} is at ${foot.y}`);
      const slid = last[i] && last[i].y < low && foot.y < low ? Math.hypot(foot.x - last[i].x, foot.z - last[i].z) : 0;
      assert.ok(slid < 0.012, `${what}: foot ${i} slides ${slid.toFixed(3)} m in a frame`);
    }
    // One of them is on the ground until the hero is on the way down to the seat.
    if (t < 1.25) assert.ok(Math.min(feet[0].y, feet[1].y) < 0.08, `${what}: both feet in the air`);
    [last, was] = [feet, t];
  });
});

test('a way through keys goes through them, stands at its ends and does not swing past them', () => {
  const keys: [number, number[]][] = [
    [0, [0]],
    [1, [2]],
    [2, [2]],
    [3, [-1]],
  ];
  for (const [t, [v]] of keys) assert.ok(Math.abs(along(keys, t)[0] - v) < 1e-9);
  assert.deepEqual([along(keys, -1), along(keys, 9)], [[0], [-1]]);
  for (let t = 0; t < 3; t += 0.01) assert.ok(along(keys, t)[0] <= 2 + 1e-9 && along(keys, t)[0] >= -1 - 1e-9);
});

function stage(phase: string) {
  const people = new Set<Person>();
  const crowd = {
    add: (look: Look, at: Partial<Person>) => {
      const p = { look, position: new THREE.Vector3(), yaw: 0, speed: 0, onPhone: false, ...at };
      people.add(p);
      return p;
    },
    remove: (p: Person) => void people.delete(p),
  } as unknown as Crowd;
  const told: string[] = [];
  const scene = { phase, place: 'tower' };
  const player = { position: new THREE.Vector3(100, 5, 50), yaw: 1, speed: 0, car: 'cobalt', onFoot: false };
  const services: Record<string, unknown> = {
    scene,
    player,
    fleet: { info: { cobalt: { width: 1.74, length: 4.48 } } },
  };
  const ctx = { use: (n: string) => services[n], find: (n: string) => services[n], emit: (n: string) => told.push(n) };
  const rigs = { m: createRig(BODIES.m), f: createRig(BODIES.f) };
  return {
    people,
    crowd,
    told,
    scene,
    player,
    services,
    start: (look?: Look) => startHero(ctx as never, crowd, rigs, look),
  };
}
const only = (people: Set<Person>) => {
  assert.equal(people.size, 1);
  return [...people][0];
};

test('a newcomer has the clothes of the first picture, others their own; the phone goes away before the seat', () => {
  const chosen: Look = { ...NEWCOMER, body: 'f', scale: 0.93, layers: [{ name: 'koylak', colour: 1 }] };
  for (const look of [undefined, chosen]) {
    const s = stage('living');
    const hero = s.start(look);
    assert.deepEqual(s.told, ['hero:ready']);
    hero.update(0.016);
    const names = () => only(s.people).look.layers.map((l) => l.name);
    assert.deepEqual(names(), [...(look ?? NEWCOMER).layers.map((l) => l.name), 'smartfon']);
    assert.equal(only(s.people).look.outfit, (look ?? NEWCOMER).outfit);
    assert.equal(only(s.people).pose?.length, 21);
    s.scene.phase = 'boarding';
    for (let i = 0; i < 60; i++) hero.update(1 / 60);
    assert.ok(!names().includes('smartfon'));
    s.scene.phase = 'flying';
    hero.update(0.016);
    assert.equal(s.people.size, 0);
  }
});

test('the picture shows the first moment, however long it stays', () => {
  const s = stage('still');
  const hero = s.start();
  const pose = () => only(s.people).pose!.flatMap((m) => m.elements);
  hero.update(0.016);
  const first = pose();
  for (let i = 0; i < 100; i++) hero.update(0.1);
  assert.deepEqual(pose(), first);
  s.scene.phase = 'living';
  hero.update(0.1);
  hero.update(0.1);
  assert.notDeepEqual(pose(), first);
});

test('the hero stands to the left of the car, on the ground there, and is gone for whoever gets out', () => {
  const s = stage('living');
  const asked: number[][] = [];
  s.services.ground = (x: number, z: number) => {
    asked.push([x, z]);
    return 7;
  };
  const hero = s.start();
  hero.update(0.016);
  const me = only(s.people);
  assert.deepEqual([me.position.x, me.position.y, me.position.z, me.yaw], [100, 7, 50, 1]);
  // Left of a car that looks along (sin yaw, cos yaw) is (cos yaw, -sin yaw).
  assert.ok((asked[0][0] - 100) * Math.cos(1) - (asked[0][1] - 50) * Math.sin(1) > 0.9);
  s.player.onFoot = true;
  hero.update(0.016);
  assert.equal(s.people.size, 0);
  // Nor does anybody lean on a car that is driven off without them.
  const other = stage('living');
  const left = other.start();
  left.update(0.016);
  other.player.speed = -3;
  left.update(0.016);
  assert.equal(other.people.size, 0);
});

test('the hand goes with the handle that the cars give, in the world', () => {
  const s = stage('living');
  const [sin, cos] = [Math.sin(1), Math.cos(1)];
  /** From the car's axes into the world. */
  const world = (out: THREE.Vector3, x: number, y: number, z: number) =>
    out.set(100 + x * cos + z * sin, 5 + y, 50 + z * cos - x * sin);
  let swung = 0;
  s.services.carDoor = {
    hinge: (out: THREE.Vector3) => world(out, 0.8, 0.95, 0.9),
    handle: (out: THREE.Vector3) => world(out, 0.8 + swung, 0.95, -0.15 + swung * 0.2),
  };
  const hero = s.start();
  hero.update(0.016);
  s.scene.phase = 'boarding';
  const hand = () => BODIES.m[HAND.R].clone().applyMatrix4(only(s.people).pose![HAND.R]);
  for (let i = 0; i < 19; i++) hero.update(1 / 60);
  assert.ok(hand().distanceTo(new THREE.Vector3(0.85, 0.95, -0.15)) < 0.04, `${hand().toArray()}`);
  swung = 0.3;
  hero.update(1 / 60);
  assert.ok(hand().distanceTo(new THREE.Vector3(1.15, 0.95, -0.1)) < 0.04, `${hand().toArray()}`);
});

test('a part of the scene that fails goes alone, and is told of once', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const s = stage('living');
  const hero = partOf('hero', s.start());
  hero.update(0.016);
  assert.equal(s.people.size, 1);
  // The car is not known yet, or no more.
  s.player.car = 'none';
  for (let i = 0; i < 3; i++) hero.update(0.016);
  assert.equal(s.people.size, 0, 'nobody is left standing there');
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /hero/);
});

test('a door whose handle is on its hinge gives a pose all the same', () => {
  const at = { x: 0.8, z: 0.9 };
  const from = placed(leaning(0), 1, -0.5, 90);
  for (const t of [0.3, 0.7, 1.8]) {
    const pose = boarding(from, t, { hinge: at, handle: { ...at, y: 0.9 } }, CARS[0]);
    assert.ok(Object.values(pose).flat().every(Number.isFinite), `${t} s: ${JSON.stringify(pose)}`);
  }
});
