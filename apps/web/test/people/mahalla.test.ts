import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { lookFor } from '../../src/people/looks.ts';
import {
  at,
  clear,
  company,
  open,
  playing,
  type Spot,
  spotOf,
  standSpot,
  startMahalla,
  visits,
} from '../../src/people/mahalla.ts';

const street = (id: string) => ({ id, width: 5, line: [0, 0, 60, 0, 120, 0] });
const empty = { roads: [], homes: [], outlines: [], trunks: [] };
/** The first street that has a spot of this kind. */
function with_(kind: 'choyxona' | 'tandir' | 'toy' | 'play') {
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
  // The keeper, at the end of the table, is the one to speak to.
  const [who, ...others] = mahalla.speakers();
  assert.equal(others.length, 0);
  assert.equal(who.role, 'keeper');
  assert.ok(people.has(who.person));
  assert.deepEqual([who.person.position.x, who.person.position.z], at(spot, 1.25, 0));
  stand(30);
  hour = 23;
  mahalla.update(1);
  assert.equal(people.size, company(spot).length, 'closing time, but one is looking');
  camera.lookAt(spot.x, 1, spot.z + 100);
  mahalla.update(1);
  assert.equal(people.size, 0);
  assert.deepEqual(mahalla.speakers(), []);
});

test('the baker reaches into the oven again and again, but not while spoken to', () => {
  const { road, spot } = with_('tandir');
  const land = { version: 1, around: () => ({ ...empty, roads: [road], homes: [road] }), floor: () => 0 };
  const crowd = { add: (_: unknown, p: object) => p as never, remove: () => {} };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(spot.x, 2, spot.z + 10);
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, { tier: 'low', hour: () => 8 });
  mahalla.update(1);
  const [{ role, person }] = mahalla.speakers();
  assert.equal(role, 'baker');
  mahalla.update(4);
  assert.equal(person.action, 'door');
  person.action = 'talk';
  mahalla.update(5);
  assert.equal(person.action, 'talk');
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
    assert.equal(people.length, 11);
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

test('children play by daylight only, clothed, and never without grown-ups', () => {
  const { road, spot } = with_('play');
  assert.deepEqual(
    [8, 9, 16, 17, 22, 3].map((h) => open('play', h)),
    [false, true, true, false, false, false],
  );
  for (const winter of [false, true]) {
    const people = company(spot, winter);
    const young = people.filter((p) => p.kind === 'boy' || p.kind === 'girl');
    assert.equal(young.length, 3);
    assert.equal(people.length - young.length, 3);
    for (const [i, c] of young.entries()) {
      const look = lookFor(spot.id + i, c.kind, winter);
      assert.ok(look.child && look.body.startsWith(c.kind) && look.scale < 1.25);
      if (winter) assert.ok(look.layers.some((l) => l.name === 'kurtka'));
    }
    // Everybody stays on the game's own ground, at any time.
    for (const [i, c] of people.entries())
      for (let t = 0; t < 8; t += 0.1) {
        const at_ = playing(spot, i, t, c);
        assert.ok(Math.hypot(at_.x - spot.x, at_.z - spot.z) < Math.hypot(2.8, 2.4), `${i} ${t}`);
      }
  }
  assert.ok(clear(spot, { ...empty, roads: [road] }));
});

/** A game on its own, with whoever comes by in `coming`; the people as they are drawn. */
function game(
  coming: () => { x: number; z: number; yaw: number; speed: number; halfWidth: number; halfLength: number }[],
  outlines: (spot: Spot) => number[][] = () => [],
) {
  const { road, spot } = with_('play');
  const walls = outlines(spot);
  const land = {
    version: 1,
    around: () => ({ ...empty, outlines: walls, roads: [road], homes: [road] }),
    floor: () => 0,
  };
  const people: { position: THREE.Vector3; speed: number }[] = [];
  const crowd = {
    add: (_: unknown, p: object) => {
      people.push(p as never);
      return p as never;
    },
    remove: () => {},
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(spot.x, 2, spot.z + 10);
  let ms = 0;
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, {
    tier: 'low',
    hour: () => 12,
    now: () => ms,
    movers: () => coming().map((m) => ({ ...m, y: 0 })),
  });
  const step = (dt: number) => {
    ms += dt * 1000;
    mahalla.update(dt);
  };
  return { spot, mahalla, people, step };
}

test('no car ever reaches the children or their grown-ups, from any side and at any speed', () => {
  for (const speed of [3, 12, 30])
    for (const yaw of [0, 1, Math.PI / 2, 2.5, Math.PI, -1.2])
      for (const off of [-1.5, 0, 1.2]) {
        let car = { x: 1e9, z: 1e9, yaw, speed, halfWidth: 0.95, halfLength: 2.3 };
        const { spot, people, step } = game(() => [car]);
        step(1.1);
        const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
        for (let d = -25; d < 25; d += speed / 30) {
          car = { ...car, x: spot.x + fx * d + fz * off, z: spot.z + fz * d - fx * off };
          step(1 / 30);
          for (const p of people) {
            const [dx, dz] = [p.position.x - car.x, p.position.z - car.z];
            const along = Math.abs(dx * fx + dz * fz);
            const across = Math.abs(dx * fz - dz * fx);
            assert.ok(along > 2.5 || across > 1.15, `speed ${speed} yaw ${yaw} off ${off}: ${along} ${across}`);
          }
        }
      }
});

test('nor does somebody on foot, and no gesture is made beside them', () => {
  let walker = { x: 1e9, z: 1e9, yaw: 0, speed: 0, halfWidth: 0.2, halfLength: 0.2 };
  const { spot, mahalla, people, step } = game(() => [walker]);
  assert.ok(!mahalla.children(spot.x, spot.z), 'nobody has come out yet');
  step(1.1);
  assert.ok(mahalla.children(spot.x + 6, spot.z));
  assert.ok(!mahalla.children(spot.x + 20, spot.z));
  for (let t = 0; t < 6; t += 1 / 30) {
    // Stands where one of them is about to be.
    const next = playing(spot, 0, t + 1.1, company(spot)[0]);
    walker = { ...walker, x: next.x, z: next.z };
    step(1 / 30);
    for (const p of people) assert.ok(Math.hypot(p.position.x - walker.x, p.position.z - walker.z) > 0.45, `${t}`);
  }
});

test('two cars side by side leave no child between them in either', () => {
  let cars: { x: number; z: number; yaw: number; speed: number; halfWidth: number; halfLength: number }[] = [];
  const { spot, people, step } = game(() => cars);
  step(1.1);
  // Parked along the street's direction, overlapping, right over the game.
  const yaw = spot.yaw;
  cars = [-0.7, 0.8].map((side) => {
    const [x, z] = at(spot, side, 0.3);
    return { x, z, yaw, speed: 0, halfWidth: 0.95, halfLength: 2.3 };
  });
  for (let i = 0; i < 90; i++) step(1 / 30);
  for (const p of people)
    for (const car of cars) {
      const [dx, dz] = [p.position.x - car.x, p.position.z - car.z];
      const along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw));
      const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
      assert.ok(along > 2.5 || across > 1.15, `${along} ${across}`);
    }
});

test('a watched game ends by half past closing, watched or not', () => {
  const { road, spot } = with_('play');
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
  camera.position.set(spot.x, 2, spot.z + 10);
  camera.lookAt(spot.x, 1, spot.z);
  let hour = 16;
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, { tier: 'low', hour: () => hour });
  mahalla.update(1);
  assert.equal(people.size, 6);
  hour = 17.2;
  mahalla.update(1);
  assert.equal(people.size, 6, 'closing time, but one is looking');
  hour = 17.6;
  mahalla.update(1);
  assert.equal(people.size, 0);
});

test('getting out of the way of cars takes nobody into a house', () => {
  let cars: { x: number; z: number; yaw: number; speed: number; halfWidth: number; halfLength: number }[] = [];
  // A house behind the game, from 3 m back.
  const house = (spot: Spot) => [
    [
      [-15, -3],
      [15, -3],
      [15, -20],
      [-15, -20],
    ].flatMap(([side, ahead]) => at(spot, side, ahead)),
  ];
  const { spot, people, step } = game(() => cars, house);
  step(1.1);
  assert.equal(people.length, 6);
  // A wall of cars across the game: the short way out is back, and the house is there.
  cars = [-4.5, -3, -1.5, 0, 1.5, 3, 4.5].map((side) => {
    const [x, z] = at(spot, side, -0.5);
    return { x, z, yaw: spot.yaw, speed: 0, halfWidth: 0.95, halfLength: 3 };
  });
  for (let i = 0; i < 90; i++) {
    step(1 / 30);
    for (const p of people) {
      const [dx, dz] = [p.position.x - spot.x, p.position.z - spot.z];
      assert.ok(dx * Math.sin(spot.yaw) + dz * Math.cos(spot.yaw) > -3, 'inside the house');
      for (const car of cars) {
        const [cx, cz] = [p.position.x - car.x, p.position.z - car.z];
        const along = Math.abs(cx * Math.sin(spot.yaw) + cz * Math.cos(spot.yaw));
        const across = Math.abs(cx * Math.cos(spot.yaw) - cz * Math.sin(spot.yaw));
        assert.ok(along > 3.2 || across > 1.15, `${along} ${across}`);
      }
    }
  }
});

test('nor does the sideways push of a car', () => {
  let cars: { x: number; z: number; yaw: number; speed: number; halfWidth: number; halfLength: number }[] = [];
  // A house beside the game, and a car that would push the grown-ups there into it.
  const house = (spot: Spot) => [
    [
      [2.95, -10],
      [20, -10],
      [20, 10],
      [2.95, 10],
    ].flatMap(([side, ahead]) => at(spot, side, ahead)),
  ];
  const { spot, people, step } = game(() => cars, house);
  step(1.1);
  assert.equal(people.length, 6);
  const [x, z] = at(spot, 1.85, 0.3);
  cars = [{ x, z, yaw: spot.yaw, speed: 0, halfWidth: 0.95, halfLength: 2.3 }];
  for (let i = 0; i < 90; i++) {
    step(1 / 30);
    for (const p of people) {
      const [dx, dz] = [p.position.x - spot.x, p.position.z - spot.z];
      assert.ok(dx * Math.cos(spot.yaw) - dz * Math.sin(spot.yaw) < 2.95, 'inside the house');
    }
  }
});

const stand = (code: string) => ({ code, x: 10, y: 0, z: 20, yaw: Math.PI / 2 });

test('art’s props get the people that belong to them, and no other prop any', () => {
  const kinds = ['tapchan-2', 'melon', 'melon-2', 'bazaar-row-3', 'atm', 'playground', 'power', 'gate', 'ev'];
  assert.deepEqual(
    kinds.map((k) => standSpot(stand(`prop-${k}`))?.kind),
    ['tapchan', 'stall', 'stall', 'row', 'atm', 'play', undefined, undefined, undefined],
  );
  // Over tea: two or three men, sitting up on the mattresses, clear of the table in the middle.
  for (let id = 1; id < 40; id++) {
    const spot = { ...standSpot(stand('prop-tapchan'))!, id };
    const men = company(spot);
    assert.ok(men.length === 2 || men.length === 3);
    for (const c of men) {
      assert.ok(c.action === 'rest' && c.up === 0.54 && /man/.test(c.kind));
      assert.ok(Math.hypot(c.x - 10, c.z - 20) >= 0.7 && Math.abs(c.x - 10) < 1.1 && Math.abs(c.z - 20) < 1.1);
    }
  }
  // The stall's front is towards +x here: the seller is behind it, looking out; a row is served from its aisle.
  const [seller] = company(standSpot(stand('prop-melon'))!);
  assert.ok(seller.x < 10 - 0.9 && Math.abs(seller.yaw - Math.PI / 2) < 1e-9);
  const [rowman] = company(standSpot(stand('prop-bazaar-row'))!);
  assert.ok(Math.abs(rowman.x - 10.3) < 1e-9);
});

test('the game by a playground is before it, by day, with grown-ups', () => {
  const spot = standSpot(stand('prop-playground'))!;
  assert.ok(Math.abs(spot.x - 14.2) < 1e-9 && spot.prop);
  assert.deepEqual(
    [8, 9, 16, 17].map((h) => open(spot.kind, h)),
    [false, true, true, false],
  );
  const people = company(spot);
  assert.ok(people.filter((p) => p.kind === 'boy' || p.kind === 'girl').length >= 2);
  assert.ok(people.some((p) => p.kind === 'elder-woman'));
  // Nobody stands among the swings: all are past the front of the frame, 2 m from its middle.
  for (const p of people) for (let t = 0; t < 8; t += 0.2) assert.ok(playing(spot, people.indexOf(p), t, p).x > 12);
});

test('somebody at a cash machine now and then, the same for everybody', () => {
  const times = Array.from({ length: 300 }, (_, i) => i * 150_000);
  const there = times.filter((t) => visits(7, t)).length;
  assert.ok(there > 50 && there < 150, `${there}`);
  assert.equal(visits(7, 1000), visits(7, 149_000));
});

test('a weak phone has people at the nearest prop only', () => {
  const land = { version: 1, around: () => ({ ...empty }), floor: () => 0 };
  const seats = [30, 4].map((x) => ({ code: 'prop-tapchan', x, y: 0, z: 0, yaw: 0 }));
  for (const [tier, places] of [
    ['low', 1],
    ['mid', 2],
  ] as const) {
    const people: { position: THREE.Vector3 }[] = [];
    const crowd = {
      add: (_: unknown, p: { position: THREE.Vector3 }) => {
        people.push(p);
        return p as never;
      },
      remove: () => {},
    };
    const mahalla = startMahalla(new THREE.Scene(), crowd, land, new THREE.PerspectiveCamera(), {
      tier,
      hour: () => 12,
      stands: () => seats,
    });
    mahalla.update(1);
    const at = new Set(people.map((p) => Math.round(p.position.x / 10)));
    assert.equal(at.size, places, tier);
    assert.ok(at.has(0) && people.every((p) => p.position.y === 0.54));
    // The tapchan is solid, and nobody is taken for an oven.
    const boxes: { halfWidth: number }[] = [];
    mahalla.boxes((b) => boxes.push(b), 4, 0);
    assert.deepEqual(
      boxes.map((b) => b.halfWidth),
      [1.1],
    );
  }
});

test('on a weak phone the company stays with its prop until nobody would see it move', () => {
  const land = { version: 1, around: () => ({ ...empty }), floor: () => 0 };
  const seats = [-10, -20].map((z) => ({ code: 'prop-tapchan', x: 0, y: 0, z, yaw: 0 }));
  const there = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      there.add(p);
      return p as never;
    },
    remove: (p: object) => void there.delete(p as never),
  };
  const camera = new THREE.PerspectiveCamera();
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, {
    tier: 'low',
    hour: () => 12,
    stands: () => seats,
  });
  const where = () => [...new Set([...there].map((p) => (p.position.z > -15 ? -10 : -20)))];
  mahalla.update(1);
  assert.deepEqual(where(), [-10]);
  // Past the middle, looking on towards the other one: it stays empty before one's eyes.
  camera.position.set(0, 2, -16);
  mahalla.update(1);
  assert.deepEqual(where(), [-10]);
  // Looking away from both.
  camera.rotation.y = Math.PI / 2;
  mahalla.update(1);
  assert.deepEqual(where(), [-20]);
});

test('out of a car’s way no child goes in among the swings of the playground', () => {
  const land = { version: 1, around: () => ({ ...empty }), floor: () => 0, outlines: [] };
  const people: { position: THREE.Vector3 }[] = [];
  const crowd = {
    add: (_: unknown, p: { position: THREE.Vector3 }) => {
      people.push(p);
      return p as never;
    },
    remove: () => {},
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 14);
  let cars: { x: number; y: number; z: number; yaw: number; speed: number; halfWidth: number; halfLength: number }[] =
    [];
  let ms = 0;
  const mahalla = startMahalla(new THREE.Scene(), crowd, land, camera, {
    tier: 'low',
    hour: () => 12,
    now: () => ms,
    movers: () => cars,
    stands: () => [{ code: 'prop-playground', x: 0, y: 0, z: 0, yaw: 0 }],
  });
  const step = () => {
    ms += 1000 / 30;
    mahalla.update(1 / 30);
  };
  mahalla.update(1.1);
  assert.ok(people.length >= 4);
  // Two cars across the game, one behind the other: the way back is shorter than the way out to the side.
  cars = [2.5, 4.5].map((z) => ({ x: 0, y: 0, z, yaw: Math.PI / 2, speed: 0, halfWidth: 0.95, halfLength: 2.3 }));
  for (let i = 0; i < 120; i++) {
    step();
    for (const { position: p } of people) assert.ok(!(Math.abs(p.x) < 3.72 && Math.abs(p.z) < 1.97), `${p.x} ${p.z}`);
  }
});
