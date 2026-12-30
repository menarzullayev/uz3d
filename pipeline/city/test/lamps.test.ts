import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAMPS, lamps } from '../src/lamps.ts';
import type { Road } from '../src/lift.ts';

const road = (kind: string, line: number[], lanes: [number, number] = [1, 1], width = 7): Road => ({
  kind,
  drive: !/foot|path|pedestrian/.test(kind),
  lanes,
  width,
  speed: 60,
  id: '1:0',
  a: 'a',
  b: 'b',
  line,
  y: [],
  bridge: false,
  tunnel: false,
  layer: 0,
});
const anywhere = () => true;
const nowhere = () => false;
const kinds = (list: { kind: number }[]) => [...new Set(list.map((l) => LAMPS[l.kind]))];

test('a street gets posts beside its kerb every 32 m, looking at the road; a crossing gets none', () => {
  const list = lamps([road('residential', [0, 0, 320, 0])], [], [], anywhere, nowhere);
  assert.equal(list.length, 10);
  // Right of who goes east is south (+z); the arm reaches back north.
  assert.ok(list.every((l) => l.z === 4.5 && l.nx === 0 && l.nz === -1 && LAMPS[l.kind] === 'lamp-road'));
  const crossed = lamps([road('residential', [0, 0, 320, 0])], [], [[list[3].x, 0, 1, 0, 7]], anywhere, nowhere);
  assert.equal(crossed.length, 9);
});

test('a wide two-way street is lit from both sides in turn', () => {
  const list = lamps([road('primary', [0, 0, 220, 0], [3, 3], 21)], [], [], anywhere, nowhere);
  assert.deepEqual(
    [...new Set(list.map((l) => l.z))].sort((a, b) => a - b),
    [-11.5, 11.5],
  );
});

test('a one-way carriageway wider than four lanes is lit from both kerbs, one of four lanes from the right', () => {
  const broad = lamps([road('primary', [0, 0, 220, 0], [6, 0], 21)], [], [], anywhere, nowhere);
  assert.equal(broad.length, 10);
  // Every post looks back at the road, whichever kerb it stands on.
  assert.ok(broad.every((l) => Math.abs(l.z) === 11.5 && l.nz === -Math.sign(l.z)));
  assert.equal(broad.filter((l) => l.z > 0).length, 5);
  const four = lamps([road('primary', [0, 0, 320, 0], [4, 0], 14)], [], [], anywhere, nowhere);
  assert.ok(four.length === 10 && four.every((l) => l.z === 8));
  // Two broad carriageways: the posts of two arms in the middle stay, and the outer kerbs are lit too.
  const two = lamps(
    [road('primary', [0, 14, 320, 14], [6, 0], 21), road('primary', [320, -14, 0, -14], [6, 0], 21)],
    [],
    [],
    anywhere,
    nowhere,
  );
  const where = (kind: string) =>
    [...new Set(two.filter((l) => LAMPS[l.kind] === kind).map((l) => l.z))].sort((a, b) => a - b);
  assert.deepEqual(where('lamp-avenue').map(Math.abs), [0]);
  assert.deepEqual(where('lamp-road'), [-25.5, 25.5]);
});

test('two carriageways of an avenue share posts of two arms in the middle', () => {
  const list = lamps(
    [road('primary', [0, 7, 320, 7], [3, 0], 10), road('primary', [320, -7, 0, -7], [3, 0], 10)],
    [],
    [],
    anywhere,
    nowhere,
  );
  assert.deepEqual(kinds(list), ['lamp-avenue']);
  assert.ok(list.length >= 9 && list.length <= 12 && list.every((l) => Math.abs(l.z) < 0.01 && Math.abs(l.nz) === 1));
});

test('walks are lit in parks only, mapped lamps stand where the map has them and no post crowds them', () => {
  const walk = [road('footway', [0, 0, 280, 0], [0, 0], 2)];
  assert.equal(lamps(walk, [], [], anywhere, nowhere).length, 0);
  assert.deepEqual(kinds(lamps(walk, [], [], anywhere, anywhere)), ['lamp-park']);
  const [mapped, ...rest] = lamps([road('residential', [0, 0, 320, 0])], [16, -5], [], anywhere, nowhere);
  assert.deepEqual([mapped.x, mapped.z, mapped.nx, mapped.nz], [16, -5, 0, 1]);
  assert.ok(rest.every((l) => Math.hypot(l.x - 16, l.z + 5) >= 14));
});

test('a street cut into short pieces is lit like one; a mapped lamp on the road or a pole under a bridge is left out', () => {
  const cut = Array.from({ length: 32 }, (_, i) => ({
    ...road('residential', [i * 10, 0, i * 10 + 10, 0]),
    id: `7:${i}`,
  }));
  assert.equal(lamps(cut, [], [], anywhere, nowhere).length, 10);
  const off = (_: number, z: number) => Math.abs(z) > 3.5;
  assert.ok(lamps([road('residential', [0, 0, 320, 0])], [16, 0], [], off, nowhere).every((l) => l.z !== 0));
  const bridge = { ...road('primary', [144, -50, 144, 50]), bridge: true };
  const under = lamps([road('residential', [0, 0, 320, 0]), bridge], [], [], anywhere, nowhere);
  assert.ok(under.length === 9 && under.every((l) => Math.abs(l.x - 144) >= 4.5));
});

test('a car park is lit from its edges, by lamps that look into it and stand on no aisle', () => {
  for (const ring of [
    [0, 0, 90, 0, 90, 50, 0, 50],
    [0, 50, 90, 50, 90, 0, 0, 0],
  ]) {
    const list = lamps([], [], [], nowhere, nowhere, [], { rings: [[ring]], open: anywhere });
    assert.deepEqual(kinds(list), ['lamp-road']);
    assert.ok(list.length >= 8 && list.length <= 12, `${list.length} lamps round 280 m`);
    // Whichever way the outline runs: just inside it, and a step the way the arm reaches goes further in.
    const inside = (x: number, z: number) => x > 0 && x < 90 && z > 0 && z < 50;
    assert.ok(list.every((l) => inside(l.x, l.z) && inside(l.x + 9 * l.nx, l.z + 9 * l.nz)));
  }
  // An aisle runs along the north edge: the post steps in behind it.
  const ring = [0, 0, 90, 0, 90, 50, 0, 50];
  const past = lamps([], [], [], nowhere, nowhere, [], { rings: [[ring]], open: (_, z) => z > 1.5 });
  assert.ok(past.some((l) => l.z > 1.5 && l.z < 4 && l.nz === 1) && past.every((l) => l.z > 1.5));
});

test('an open square gets lanterns of its own, only where no other lamp stands and a post may', () => {
  const square = [[5, 5, 145, 5, 145, 145, 5, 145]];
  const bare = lamps([], [], [], anywhere, nowhere, [square]);
  assert.deepEqual(kinds(bare), ['lamp-park']);
  assert.ok(bare.length >= 16 && bare.length <= 36, `${bare.length} lanterns on 2 ha`);
  assert.ok(bare.every((l) => l.x >= 5 && l.x <= 145 && l.z >= 5 && l.z <= 145));
  // Nobody stands in the dark: from anywhere on it, its corners too, the next lantern is near.
  for (let x = 5; x <= 145; x += 5)
    for (let z = 5; z <= 145; z += 5)
      assert.ok(
        bare.some((l) => Math.hypot(l.x - x, l.z - z) < 19),
        `${x} ${z}`,
      );
  assert.ok(lamps([], [], [], (x) => x < 70, nowhere, [square]).every((l) => l.x < 70));
  // Lamps the map has light their part of it.
  const mapped = lamps([], [70, 70], [], anywhere, nowhere, [square]);
  assert.ok(mapped.slice(1).every((l) => Math.hypot(l.x - 70, l.z - 70) >= 20));
});
