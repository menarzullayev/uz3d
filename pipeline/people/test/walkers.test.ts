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
import { startPedestrians } from '../../../apps/web/src/people/pedestrians.ts';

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
    hour: 8,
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
  const start = (most: number, hour: number) =>
    startPedestrians(new THREE.Scene(), crowd as never, [long], camera, { radius: 150, most, hour, now: () => 5e6 });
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
