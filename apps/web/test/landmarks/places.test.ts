// A place must be walkable with the game's own walker: from the spot inside the door, through the gates, down the
// stair and along the platform, without ever getting onto the track.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type Place, wanted, within } from '../../src/landmarks/places.ts';
import { city, FOOT, type Keys, type Solids, walk, walker } from '../../src/people/foot.ts';

type Walkable = Place & {
  doors: { street: { x: number; z: number }; inside: { x: number; y: number; z: number; yaw: number } }[];
  walls: { y: number[]; outline: number[] }[];
};
const read = (code: string): Walkable =>
  JSON.parse(readFileSync(new URL(`../../../../assets/places/${code}.json`, import.meta.url), 'utf8'));
const place = read('metro-kosmonavtlar');
const door = place.doors[0].inside;
const platform = Math.min(...place.decks.filter((_, i) => i % 3 === 1));

/** The game's own walls (`city`) between their heights, over the highest floor in reach: none, nowhere to stand. */
// shortcut: the floor lookup is ours until `solidsOf` of people/places.ts (PR 224) is on main; use that then.
function solidsFrom(start: number, { decks, walls } = place): Solids {
  let feet = start;
  const rings = walls.map(({ y, outline }) => ({ y, ring: city([outline], [], () => {}) }));
  return {
    floor(x, z, y = feet) {
      feet = y;
      let best = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < decks.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = decks.slice(i, i + 9);
        const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area;
        const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
        if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
        const height = u * ay + v * by + (1 - u - v) * cy;
        if (height <= y + FOOT.step && height > best) best = height;
      }
      return best === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : best;
    },
    push(x, z, radius) {
      for (let pass = 0; pass < 2; pass++)
        for (const { y, ring } of rings) if (feet >= y[0] && feet <= y[1]) [x, z] = ring.push(x, z, radius);
      return [x, z];
    },
  };
}

// The hall's frame (x along the platform, z across), as the maker lays it out.
const turn = (-21.8 * Math.PI) / 180;
const world = (u: number, v: number): [number, number] => [
  -1254.5 + Math.cos(turn) * u + Math.sin(turn) * v,
  681.6 - Math.sin(turn) * u + Math.cos(turn) * v,
];

const keys: Keys = { forward: true, back: false, left: false, right: false, run: false, jump: false };
/** Walks towards a spot and returns how far from it one was stopped. */
function go(w: ReturnType<typeof walker>, solids: Solids, [x, z]: [number, number], seconds = 90) {
  for (let t = 0; t < seconds && Math.hypot(x - w.x, z - w.z) > 0.25; t += 0.1) {
    w.look = w.yaw = Math.atan2(x - w.x, z - w.z);
    walk(w, keys, solids, 0.1);
  }
  return Math.hypot(x - w.x, z - w.z);
}
/** Where a walker who starts at one spot on the platform ends up after heading for another. */
function stopped(from: [number, number], to: [number, number]): [number, number] {
  const w = walker(...[from[0], platform, from[1]], 0);
  w.grounded = true;
  go(w, solidsFrom(platform), to, 15);
  const [dx, dz] = [w.x + 1254.5, w.z - 681.6];
  return [Math.cos(turn) * dx - Math.sin(turn) * dz, Math.sin(turn) * dx + Math.cos(turn) * dz];
}

/** Where each station's hall lies and how it is turned: both are laid out by the same maker. */
const STATIONS: [code: string, x: number, z: number, heading: number][] = [
  ['metro-kosmonavtlar', -1254.5, 681.6, -21.8],
  ['metro-navoiy', -2120.4, -968.4, -94.9],
  ['metro-mustaqillik', -702.9, -462.2, -20.1],
  ['metro-paxtakor', -2033.9, -708.2, -5.9],
  ['metro-amir-temur', 281.1, -145.8, 30.6],
];

test('from each station door to the far end of its platform', () => {
  for (const [code, x, z, heading] of STATIONS) {
    const station = read(code);
    const inside = station.doors[0].inside;
    const angle = (heading * Math.PI) / 180;
    const at = (u: number, v: number): [number, number] => [
      x + Math.cos(angle) * u + Math.sin(angle) * v,
      z - Math.sin(angle) * u + Math.cos(angle) * v,
    ];
    const solids = solidsFrom(inside.y, station);
    const w = walker(inside.x, inside.y, inside.z, inside.yaw);
    w.grounded = true;
    assert.ok(Math.abs(solids.floor(inside.x, inside.z, inside.y) - inside.y) < 1e-6, `${code}: no floor inside`);
    const route = [at(-53.25, 14), at(-53.25, 8), at(-53.25, 0), at(-51, 0), at(-42, 0), at(46, 1)];
    for (const [i, spot] of route.entries())
      assert.ok(go(w, solids, spot) <= 0.25, `${code}: waypoint ${i} was not reached`);
    const floor = Math.min(...station.decks.filter((_, i) => i % 3 === 1));
    assert.ok(Math.abs(w.y - floor) < 0.05, `${code}: on the platform, not at ${w.y}`);
  }
});

test('neither platform edge, the stair side nor a column can be walked through', () => {
  for (const side of [-1, 1]) {
    const [, v] = stopped(world(46, 0), world(46, side * 9));
    assert.ok(v * side > 4 && v * side < 4.8, `the edge stops the walker, at ${v}`);
  }
  const [, beside] = stopped(world(-47, 4.2), world(-47, 0));
  assert.ok(beside > 3.2, `the balustrade stops the walker, at ${beside}`);
  const [u] = stopped(world(-6, 3.4), world(0, 3.4));
  assert.ok(u < -3.4, `the column stops the walker, at ${u}`);
});

test('the inside is drawn from under the street only', () => {
  const eye = { x: door.x, y: door.y + 2, z: door.z };
  assert.equal(within(place, eye), true);
  assert.equal(within(place, { ...eye, y: place.top + 1 }), false);
  assert.equal(within(place, { ...eye, x: eye.x + 500 }), false);
});

/**
 * From the first door of a round hall towards its axis `centre`, then along `route` up a stair, then at the gallery
 * railing at each of `rails` degrees. Spots are `[degrees from south, metres from the axis]`.
 */
function tour(
  code: string,
  [cx, cz]: [number, number],
  { route, rails, gallery }: { route: [number, number][]; rails: number[]; gallery: { walk: number; edge: number } },
) {
  const hall = read(code);
  const { inside } = hall.doors[0];
  const spot = (degrees: number, r: number): [number, number] => {
    const a = (degrees * Math.PI) / 180;
    return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
  };
  const radius = (w: { x: number; z: number }) => Math.hypot(w.x - cx, w.z - cz);
  const solids = solidsFrom(inside.y, hall);
  const w = walker(inside.x, inside.y, inside.z, inside.yaw);
  w.grounded = true;

  go(w, solids, spot(0, 0), 60);
  const stopped = radius(w);
  for (const [i, [degrees, r]] of route.entries())
    assert.ok(go(w, solids, spot(degrees, r)) <= 0.25, `waypoint ${i} was not reached`);
  assert.ok(Math.abs(w.y - inside.y - 5) < 0.05, `on the gallery, not at ${w.y}`);

  // The railing: far from the stair, and close beside it on either hand.
  for (const degrees of rails) {
    go(w, solids, spot(degrees, gallery.walk), 15);
    go(w, solids, spot(degrees, gallery.edge - 5), 15);
    assert.ok(radius(w) > gallery.edge, `the railing at ${degrees} stops the walker, at ${radius(w)}`);
    assert.ok(Math.abs(w.y - inside.y - 5) < 0.05, `fell off the gallery at ${degrees}, to ${w.y}`);
  }
  assert.equal(within(hall, { x: w.x, y: w.y + 2.3, z: w.z }), true);
  return stopped;
}

test('Chorsu: from the south door round the counters, up the east stair and along the gallery', () => {
  const pool = tour('chorsu-inside', [-3733, -1720], {
    // biome-ignore format: a route reads as one line
    route: [[0, 31], [45, 31], [75, 30], [85, 29], [86, 23.3], [90, 23.3], [90, 35.5]],
    rails: [70, 85, 95],
    gallery: { walk: 35.5, edge: 33.2 },
  });
  assert.ok(pool > 5 && pool < 5.7, `the pool stops the walker, at ${pool}`);
});

test('Temurids museum: from the portal to the Quran stand, up the east stair and along the gallery', () => {
  const stand = tour('temurids-inside', [-59.7, -264.6], {
    // biome-ignore format: a route reads as one line
    route: [[0, 10], [45, 10], [90, 8.5], [90, 19]],
    rails: [70, 83, 97],
    gallery: { walk: 19, edge: 16.7 },
  });
  assert.ok(stand > 1.6 && stand < 2.2, `the stand stops the walker, at ${stand}`);
});

test('the choyxona: from its door to the samovar, not through the pool or out of the wall', () => {
  const hall = read('blue-domes-inside');
  const inside = hall.doors[0].inside;
  // Metres from the cafe's own middle, as its outline is given.
  const at = (x: number, z: number): [number, number] => [-1065.6 + x, 496.3 + z];
  const solids = solidsFrom(inside.y, hall);
  const w = walker(inside.x, inside.y, inside.z, inside.yaw);
  w.grounded = true;
  for (const [i, spot] of [at(7, 6), at(0, 7), at(-7, 1), at(-8, -8), at(-8.5, -11)].entries())
    assert.ok(go(w, solids, spot) <= 0.25, `waypoint ${i} was not reached`);
  assert.ok(go(w, solids, at(-9, -12.5), 10) > 0.6, 'the counter stops the walker');
  const by = walker(...[at(1, 6)[0], inside.y, at(1, 6)[1]], 0);
  by.grounded = true;
  go(by, solidsFrom(inside.y, hall), at(1, 0), 10);
  assert.ok(Math.hypot(by.x - at(1, 0)[0], by.z - at(1, 0)[1]) > 1.9, 'the pool stops the walker');
  go(by, solidsFrom(inside.y, hall), at(1, 40), 30);
  assert.ok(by.z < 496.3 + 20, `the wall stops the walker, at ${by.z - 496.3}`);
});

test('at every door one stands on a floor, clear of the walls', () => {
  for (const each of [
    place,
    read('metro-navoiy'),
    read('metro-paxtakor'),
    read('metro-amir-temur'),
    read('blue-domes-inside'),
    read('chorsu-inside'),
    read('temurids-inside'),
    read('tsum-inside'),
    read('navoi-inside'),
  ])
    for (const { inside } of each.doors) {
      const solids = solidsFrom(inside.y, each);
      assert.ok(Math.abs(solids.floor(inside.x, inside.z, inside.y) - inside.y) < 1e-6, 'a floor inside');
      const [x, z] = solids.push(inside.x, inside.z, 0.3);
      assert.ok(Math.hypot(x - inside.x, z - inside.z) < 0.01, 'no wall at the door');
    }
});

test('the inside is loaded near the door, not before', () => {
  const [{ street }] = place.doors;
  const from = (metres: number) => wanted(place, { x: street.x - metres, y: place.top + 5, z: street.z });
  assert.equal(from(50), true);
  assert.equal(from(70), false);
});

test('a hall above the ground is not drawn for someone standing in front of it', () => {
  for (const [code, cx, cz] of [
    ['chorsu-inside', -3733, -1720],
    ['temurids-inside', -59.7, -264.6],
    ['blue-domes-inside', -1065.6, 496.3],
  ] as const) {
    const hall = read(code);
    for (const { street, inside } of hall.doors) {
      // The walking camera: 4 m behind a walker who faces the door, at the height of the floor inside.
      const away = Math.hypot(street.x - cx, street.z - cz);
      const [x, z] = [street.x + ((street.x - cx) / away) * 4, street.z + ((street.z - cz) / away) * 4];
      const eye = { x, y: inside.y + 2.3, z };
      assert.equal(within(hall, eye), false, `${code} drawn from ${x}, ${z}`);
      assert.equal(wanted(hall, eye), true, 'and loaded by then');
    }
  }
});

test('every column under a round gallery stops a walker, those beside the stairs too', () => {
  for (const [code, cx, cz, r] of [
    ['chorsu-inside', -3733, -1720, 33.45],
    ['temurids-inside', -59.7, -264.6, 16.95],
  ] as const) {
    const hall = read(code);
    const { y } = hall.doors[0].inside;
    // The columns stand at every other seam of the 48; walk at each from the wall's side.
    for (let i = 1; i < 48; i += 2) {
      const a = (i / 48) * Math.PI * 2;
      const at = (from: number): [number, number] => [cx + Math.sin(a) * from, cz + Math.cos(a) * from];
      const [x, z] = at(r + 2);
      const w = walker(x, y, z, 0);
      w.grounded = true;
      assert.ok(go(w, solidsFrom(y, hall), at(r), 5) > 0.4, `${code}: column ${i} is walked through`);
    }
  }
});

test('TsUM: in at the door, up the escalator and round the gallery; the counter and the rail stop the walker', () => {
  const hall = read('tsum-inside');
  const inside = hall.doors[0].inside;
  // The store's own frame (x along the front, z inwards), as the maker lays it out.
  const h = (-18.4 * Math.PI) / 180;
  const at = (x: number, z: number): [number, number] => [
    -864.95 + Math.cos(h) * x + Math.sin(h) * z,
    291.25 - Math.sin(h) * x + Math.cos(h) * z,
  ];
  const solids = solidsFrom(inside.y, hall);
  const w = walker(inside.x, inside.y, inside.z, inside.yaw);
  w.grounded = true;
  for (const [i, spot] of [at(4, 9), at(4, 18), at(4, 31), at(4, 33), at(11, 33), at(11, 21)].entries())
    assert.ok(go(w, solids, spot) <= 0.25, `waypoint ${i} was not reached`);
  assert.ok(Math.abs(w.y - inside.y - 5) < 0.2, `on the first floor, at ${w.y - inside.y}`);
  assert.ok(go(w, solids, at(0, 21), 10) > 1.5, 'the rail round the atrium stops the walker');
  const by = walker(inside.x, inside.y, inside.z, inside.yaw);
  by.grounded = true;
  const ground = solidsFrom(inside.y, hall);
  go(by, ground, at(0, 9), 10);
  assert.ok(go(by, ground, at(0, 17), 10) > 2, 'the counter in the middle stops the walker');
});

test('from the steps of the Navoiy theatre through the foyer into the stalls', () => {
  const theatre = read('navoi-inside');
  const angle = (-110.31 * Math.PI) / 180;
  const at = (u: number, v: number): [number, number] => [
    -732.4 + Math.cos(angle) * u + Math.sin(angle) * v,
    216 - Math.sin(angle) * u + Math.cos(angle) * v,
  ];
  const floor = theatre.doors[0].inside.y;
  const solids = solidsFrom(floor - 0.6, theatre);
  const [x, z] = at(0, 8.5);
  const w = walker(x, floor - 0.6, z, 0);
  w.grounded = true;
  assert.ok(go(w, solids, at(0, -30)) <= 0.25, 'into the stalls');
  assert.ok(Math.abs(w.y - floor) < 0.05, `on the theatre floor, not at ${w.y}`);
  assert.ok(go(w, solids, at(-6, -30), 10) > 4, 'the seats stop the walker');
  go(w, solids, at(0, -30), 10);
  assert.ok(go(w, solids, at(0, -50), 20) > 5, 'and so does the pit before the stage');
});
