// Pedestrians: the same everywhere, never jumping, crossing only at the zebra and on their light.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  blocks,
  dayOf,
  green,
  place,
  share,
  tashkentHour,
  walkerAt,
  walkers,
} from '../../../apps/game/src/life/walkers.ts';
import { startPedestrians, unseen } from '../../../apps/web/src/people/pedestrians.ts';

// A straight street along x, 12 m wide, so z is the distance from its middle.
const straight = { p: [0, 0, 200, 0, 400, 0], width: 12 };

test('a street is cut into blocks with a crossing near each end; alleys and stubs have none', () => {
  const list = blocks([straight, { p: [0, 0, 100, 0], width: 4 }, { p: [0, 0, 30, 0], width: 12 }]);
  assert.equal(list.length, 3);
  assert.ok(list.every((b) => b.street === straight));
  assert.equal(list[0].from, 6);
  assert.ok(Math.abs(list[2].to - 394) < 1e-9);
  // Neighbours share their crossing.
  assert.equal(list[1].from, list[0].to);
  assert.equal(list[1].id, list[0].id + 1);
});

test('the same streets give the same people at the same places', () => {
  const at = () => walkers(blocks([straight])[1]).map((w) => walkerAt(w, 1_800_000_123.4));
  assert.deepEqual(at(), at());
  assert.ok(at().length > 4);
});

test('nobody jumps, also when the round starts again, and speed is what they do', () => {
  for (const w of walkers(blocks([straight])[0])) {
    let last = walkerAt(w, 0);
    for (let t = 0.1; t < 2 * w.period + 1; t += 0.1) {
      const now = walkerAt(w, t);
      const moved = Math.hypot(now.x - last.x, now.z - last.z);
      assert.ok(moved < 0.16, `${w.id} moved ${moved} at ${t}`);
      assert.ok(now.speed >= 0 && now.speed <= 1.5 + 1e-9);
      // Within one stretch of the round (the same way being faced) the steps go where the face points.
      if (now.speed > 0 && last.speed > 0 && now.yaw === last.yaw && moved > 0.09) {
        const heading = Math.atan2(now.x - last.x, now.z - last.z);
        const off = Math.abs(Math.atan2(Math.sin(heading - now.yaw), Math.cos(heading - now.yaw)));
        assert.ok(off < 0.1, `${w.id} faces ${off} off at ${t}`);
      }
      last = now;
    }
  }
});

test('the carriageway is only walked on a zebra, and only entered on green', () => {
  let crossings = 0;
  for (const b of blocks([straight]))
    for (const w of walkers(b)) {
      let was = walkerAt(w, 999.9);
      let waiting = 999.9;
      for (let t = 1000; t < 1000 + w.period; t += 0.1) {
        const now = walkerAt(w, t);
        if (Math.abs(now.z) < 6) {
          const end = Math.abs(now.x - b.from) < 0.5 ? 0 : Math.abs(now.x - b.to) < 0.5 ? 1 : -1;
          assert.ok(end >= 0, `${w.id} in the road at x=${now.x}`);
          assert.ok(Math.abs(was.z) < 6 || green(b.id + end, waiting), `${w.id} starts on red at ${waiting}`);
          if (Math.abs(was.z) >= 6) crossings++;
        }
        // The last moment before the first step off the pavement.
        if (Math.abs(now.z) >= Math.abs(was.z) - 1e-9) waiting = t;
        was = now;
      }
    }
  assert.ok(crossings > 10, `${crossings}`);
});

test('nobody walks along another road, and no zebra lies inside a junction', () => {
  // A twin carriageway 9 m away covers the pavement on that side.
  const twin = { p: [0, 9, 400, 9], width: 12 };
  const [b] = blocks([straight, twin]);
  assert.deepEqual(b.open, [false, true]);
  const people = walkers(b);
  assert.ok(people.length > 2);
  for (const w of people)
    for (let t = 0; t < w.period; t += 1) assert.ok(walkerAt(w, t).z <= -6, `${walkerAt(w, t).z}`);
  // A road across where the first zebra would be, 6 m from the end.
  const [c] = blocks([straight, { p: [6, -50, 6, 50], width: 10 }]);
  assert.ok(c.from > 11 && c.from < 16, `${c.from}`);
});

test('a bend does not throw people sideways', () => {
  const [b] = blocks([{ p: [0, 0, 60, 0, 60, 60], width: 12 }]);
  let last = place(b, 40, 8);
  for (let d = 40; d < 80; d += 0.1) {
    const now = place(b, d, 8);
    assert.ok(Math.hypot(now.x - last.x, now.z - last.z) < 0.5, `${d}`);
    last = now;
  }
});

test('few are out at night, everybody in the morning and evening, by Tashkent time', () => {
  assert.ok(share(3) < 0.05 && share(8) === 1 && share(18) === 1);
  assert.ok(share(27) === share(3) && share(8.5) < 1 && share(8.5) > share(9));
  assert.equal(tashkentHour(Date.UTC(2027, 0, 1, 22, 30)), 3.5);
});

test('nobody appears or vanishes right beside a camera that moves', () => {
  const people = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      people.add(p);
      return p;
    },
    remove: (p: { position: THREE.Vector3 }) => void people.delete(p),
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(100, 2, 0);
  const long = { p: [0, 0, 3000, 0], width: 12 };
  const update = startPedestrians(new THREE.Scene(), crowd as never, [long], camera, {
    radius: 150,
    most: 20,
    hour: () => 8,
    now: () => 5e6,
  });
  update(1 / 60);
  for (let step = 0; step < 30; step++) {
    const before = new Set(people);
    camera.position.x += 15;
    update(1.1);
    const changed = [...people, ...before].filter((p) => people.has(p) !== before.has(p));
    for (const p of changed) assert.ok(Math.abs(p.position.x - camera.position.x) > 40, `${p.position.x}`);
    assert.ok(people.size <= 20);
  }
});

test('when the market takes its share of the crowd, nobody in sight vanishes', () => {
  const people = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      people.add(p);
      return p;
    },
    remove: (p: { position: THREE.Vector3 }) => void people.delete(p),
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(100, 2, 0);
  camera.rotation.y = -Math.PI / 2; // looking along the street
  let taken = 0;
  const update = startPedestrians(new THREE.Scene(), crowd as never, [{ p: [0, 0, 3000, 0], width: 12 }], camera, {
    radius: 150,
    most: 40,
    hour: () => 8,
    now: () => 5e6,
    taken: () => taken,
  });
  update(1 / 60);
  const before = [...people];
  taken = 35;
  update(1.1);
  const hidden = unseen(camera, 150 * 0.75);
  const gone = before.filter((p) => !people.has(p));
  assert.ok(gone.length > 0 && people.size > 5, `${gone.length} gone, ${people.size} stay`);
  assert.ok(gone.every((p) => hidden(p.position.x, p.position.y, p.position.z)));
});

test('only those near the camera are drawn, no more than asked, and fewer at night', () => {
  const people = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      people.add(p);
      return p;
    },
    remove: (p: { position: THREE.Vector3 }) => void people.delete(p),
  };
  const long = { p: [0, 0, 3000, 0], width: 12 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(100, 2, 0);
  const start = (most: number, hour: number, lively?: () => boolean) =>
    startPedestrians(new THREE.Scene(), crowd as never, [long], camera, {
      radius: 150,
      most,
      hour: () => hour,
      now: () => 5e6,
      lively,
    });
  const day = start(1000, 8);
  day(1 / 60);
  const count = people.size;
  assert.ok(count > 10 && [...people].every((p) => Math.abs(p.position.x - 100) < 155), `${count}`);
  camera.position.x = 2900;
  day(1.1);
  assert.ok([...people].every((p) => Math.abs(p.position.x - 2900) < 155));
  people.clear();
  start(7, 8)(1 / 60);
  assert.equal(people.size, 7);
  people.clear();
  start(1000, 3)(1 / 60);
  assert.ok(people.size < count / 5, `${people.size}`);
  // Where the first scene is, about twice as many.
  camera.position.x = 100;
  people.clear();
  start(1000, 8, () => true)(1 / 60);
  assert.ok(people.size > count * 1.5, `${people.size} against ${count}`);
});

test('Friday, the weekend and holidays by the calendar of Tashkent', () => {
  const noon = (date: string) => Date.parse(`${date}T12:00:00+05:00`);
  assert.equal(dayOf(noon('2027-01-07')), 'work');
  assert.equal(dayOf(noon('2027-01-08')), 'friday');
  assert.equal(dayOf(noon('2027-01-09')), 'weekend');
  assert.equal(dayOf(noon('2027-03-21')), 'feast');
  assert.equal(dayOf(noon('2027-05-17')), 'feast');
  // Half past midnight in Tashkent is still the evening before in Greenwich.
  assert.equal(dayOf(Date.parse('2027-08-31T19:30:00Z')), 'feast');
  assert.ok(share(12, 'feast') > share(12));
  assert.ok(share(3, 'feast') === share(3));
  assert.ok(share(7, 'weekend') < share(7));
  assert.equal(share(14, 'weekend'), share(14));
  // Nobody vanishes from one minute to the next.
  for (let h = 0; h < 24; h += 1 / 60)
    assert.ok(Math.abs(share(h + 1 / 60, 'weekend') - share(h, 'weekend')) < 0.03, `${h}`);
});

test('near a bazaar a block has twice the people, and the same ones first', () => {
  const [block] = blocks([{ p: [0, 0, 160, 0], width: 12 }]);
  const usual = walkers(block);
  const busy = walkers(block, true);
  assert.ok(busy.length >= usual.length * 2 - 1, `${busy.length} of ${usual.length}`);
  assert.deepEqual(
    busy.slice(0, usual.length).map((w) => w.id),
    usual.map((w) => w.id),
  );
});

/** A crowd that only remembers who is there. */
function counted() {
  const people = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      people.add(p);
      return p;
    },
    remove: (p: { position: THREE.Vector3 }) => void people.delete(p),
  };
  return { people, crowd: crowd as never };
}

test('when the hour turns, nobody comes or goes in the picture close by', () => {
  const { people, crowd } = counted();
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 2000);
  camera.position.set(500, 2, 0);
  camera.lookAt(600, 1.5, 0);
  let hour = 8;
  const long = { p: [0, 0, 3000, 0], width: 12 };
  const update = startPedestrians(new THREE.Scene(), crowd, [long], camera, {
    radius: 150,
    most: 1000,
    hour: () => hour,
    now: () => 5e6,
  });
  update(1 / 60);
  const full = people.size;
  const view = new THREE.Frustum();
  const seen = (p: THREE.Vector3) => {
    view.setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    return Math.abs(p.x - 500) < 112 && view.containsPoint(new THREE.Vector3(p.x, p.y + 0.9, p.z));
  };
  const turn = (to: number) => {
    const before = new Set(people);
    hour = to;
    update(1.1);
    const changed = [...people, ...before].filter((p) => people.has(p) !== before.has(p));
    for (const p of changed) assert.ok(!seen(p.position), `${p.position.toArray()} at ${to}`);
    return changed.length;
  };
  assert.ok(turn(3) > 0 && people.size < full, `${people.size} of ${full}`);
  assert.ok(turn(8) > 0);
  // Looking the other way, those who stayed for the picture are free to go.
  const stayed = people.size;
  hour = 3;
  camera.lookAt(400, 1.5, 0);
  update(1.1);
  assert.ok(people.size < stayed / 2, `${people.size} of ${stayed}`);
});

test('at night more are about where it is lit', () => {
  const street = { p: [0, 0, 400, 0], width: 10 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(200, 2, 0);
  const at = (hour: number, lit: { x: number; z: number }[]) => {
    const { people, crowd } = counted();
    startPedestrians(new THREE.Scene(), crowd, [street], camera, {
      radius: 300,
      most: 1000,
      hour: () => hour,
      lit,
      now: () => 5e6,
    })(1 / 60);
    return people.size;
  };
  assert.ok(at(22, [{ x: 200, z: 20 }]) > at(22, []));
  assert.equal(at(14, [{ x: 200, z: 20 }]), at(14, []));
});

test('some walk two together, and stay together', () => {
  const [b] = blocks([straight]);
  const people = walkers(b);
  const pairs = people.filter((w) => w.beside).map((w) => [people[people.indexOf(w) - 1], w]);
  assert.ok(pairs.length > 0);
  for (const [a, w] of pairs) {
    assert.equal(a.rank, w.rank);
    for (let t = 0; t < a.period; t += 7) {
      const [p, q] = [walkerAt(a, t), walkerAt(w, t)];
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 0.66, `${t}`);
      // Neither past the pavement people keep to.
      assert.ok(Math.abs(p.z) <= 8.31 && Math.abs(q.z) <= 8.31, `${p.z} ${q.z}`);
    }
  }
});

test('paint near an end of a short street does not take its people away', () => {
  for (const at of [1, 8, 15, 22, 29]) {
    const list = blocks([{ p: [0, 0, 30, 0], width: 12, every: true, zebras: [at] }]);
    assert.ok(
      list.some((b) => b.to - b.from >= 8),
      `paint at ${at}: ${list.map((b) => [b.from, b.to])}`,
    );
  }
});

test('a painted crossing follows the nearest light, and the other light keeps its own', () => {
  const [first, second] = [() => true, () => false];
  const lights = [
    { at: 100, may: first },
    { at: 140, may: second },
  ];
  const list = blocks([{ p: [0, 0, 400, 0], width: 12, zebras: [128], lights }]);
  const at = (d: number) => list.find((b) => b.to === d)?.may[1];
  assert.equal(at(100), first);
  assert.equal(at(128), second);
});

test('streets that arrive a moment after the camera has its people, in the picture too', () => {
  const { people, crowd } = counted();
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 2000);
  camera.position.set(500, 2, 0);
  camera.lookAt(600, 1.5, 0);
  let streets: ReturnType<typeof blocks> = [];
  let version = 1;
  const land = {
    get version() {
      return version;
    },
    blocks: () => streets,
    floor: () => 0,
  };
  const update = startPedestrians(new THREE.Scene(), crowd, land, camera, {
    radius: 150,
    most: 1000,
    hour: () => 8,
    now: () => 5e6,
  });
  update(1 / 60);
  streets = blocks([{ p: [0, 0, 3000, 0], width: 12 }]);
  version = 2;
  update(1.1);
  assert.ok([...people].some((p) => p.position.x > 545 && p.position.x < 610));
});

test('nobody walks a footway where it is shut, as at the stair of a metro', () => {
  const shut = (x: number, z: number) => Math.hypot(x - 100, z) < 5;
  const out = blocks([{ p: [0, 0, 200, 0], width: 6, path: true, every: true }], shut);
  assert.equal(out.length, 2);
  const all = out.flatMap((b) => walkers(b));
  assert.ok(all.length > 2);
  for (const w of all)
    for (let time = 0; time < w.period; time++) {
      const { x, z } = walkerAt(w, time);
      assert.ok(!shut(x, z), `${x} ${z}`);
    }
});
