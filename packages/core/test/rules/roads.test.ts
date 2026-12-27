import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityRoads, type Point, type Road, type Streets, streetsOf } from '../../src/rules/index.ts';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('the way follows the streets, takes the shorter one and snaps to them', () => {
  // A square block with one long way round and a diagonal; and a street that touches nothing.
  const s = streetsOf([
    { line: [0, 0, 100, 0, 100, 100] },
    { line: [0, 0, 0, 100, 100, 100] },
    { line: [0, 0, 100, 100] },
    { line: [500, 500, 600, 500] },
  ]);
  const way = s.way([-3, 1], [99, 98])!;
  close(way.metres, Math.hypot(100, 100));
  assert.deepEqual(way.line, [0, 0, 100, 100]);
  // Places come from the biggest part only.
  assert.equal(places(s, 0, 0, 0, 5000).length, 4);
  assert.deepEqual(s.way([0, 0], [550, 500])!.line.slice(-2), [100, 100]);
});

/** Every stopping place there is, by asking many times. */
function places(s: Streets, x: number, z: number, near: number, far: number): Point[] {
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const found = new Map<string, Point>();
  for (let i = 0; i < 3000; i++) {
    const p = s.pick(x, z, near, far, random);
    if (p) found.set(`${p}`, p);
  }
  return [...found.values()];
}

test('places are picked from the ring asked for, also when hardly anything is in it', () => {
  const s = streetsOf([{ line: [0, 0, 100, 0, 200, 0, 300, 0] }]);
  assert.deepEqual(
    places(s, 0, 0, 100, 200)
      .map(([x]) => x)
      .sort((a, b) => a - b),
    [100, 200],
  );
  // One place of thousands: random tries miss it, so the ring is listed.
  const line = Array.from({ length: 4000 }, (_, i) => (i % 2 ? 0 : i / 100));
  assert.deepEqual(
    streetsOf([{ line: [...line, 500, 0] }]).pick(0, 0, 400, 600, () => 0),
    [500, 0],
  );
  assert.equal(
    s.pick(0, 0, 400, 600, () => 0),
    undefined,
  );
});

test('a one-way street is driven one way, and nobody is sent into a dead end', () => {
  // A ring driven anticlockwise, and a one-way spur that leads out of it and ends.
  const ring: Road[] = [
    { line: [0, 0, 100, 0], oneWay: true },
    { line: [100, 0, 100, 100], oneWay: true },
    { line: [100, 100, 0, 100], oneWay: true },
    { line: [0, 100, 0, 0], oneWay: true },
  ];
  const s = streetsOf([...ring, { line: [100, 0, 300, 0], oneWay: true }]);
  close(s.way([0, 0], [100, 0])!.metres, 100);
  close(s.way([100, 0], [0, 0])!.metres, 300);
  assert.ok(!places(s, 0, 0, 0, 1000).some(([x]) => x === 300));
});

test('the way is the shortest one on a grid with holes and one-way streets, checked against brute force', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const roads: Road[] = [];
  const N = 8;
  // Uneven spacing, so that shortest ways differ.
  const at = (k: number) => k * 100 + (k % 3) * 17;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const oneWay = () => random() < 0.3;
      if (i + 1 < N && random() < 0.85) roads.push({ line: [at(i), at(j), at(i + 1), at(j)], oneWay: oneWay() });
      if (j + 1 < N && random() < 0.85) roads.push({ line: [at(i), at(j), at(i), at(j + 1)], oneWay: oneWay() });
    }
  }
  const s = streetsOf(roads);
  const all = places(s, 0, 0, 0, 10_000);
  assert.ok(all.length > 20);
  const key = (p: Point) => `${p}`;
  const edges = roads.flatMap(({ line: [ax, az, bx, bz], oneWay }) => {
    const [a, b]: Point[] = [
      [ax, az],
      [bx, bz],
    ];
    const m = Math.hypot(bx - ax, bz - az);
    return oneWay
      ? [{ a, b, m }]
      : [
          { a, b, m },
          { a: b, b: a, m },
        ];
  });
  for (const [from, to] of [
    [all[0], all.at(-1)!],
    [all.at(-1)!, all[0]],
    [all[5], all[17]],
    // Again: a search leaves nothing behind for the next one.
    [all[0], all.at(-1)!],
  ]) {
    const best = new Map([[key(from), 0]]);
    for (let round = 0; round < N * N; round++) {
      for (const e of edges) {
        const d = (best.get(key(e.a)) ?? Number.POSITIVE_INFINITY) + e.m;
        if (d < (best.get(key(e.b)) ?? Number.POSITIVE_INFINITY)) best.set(key(e.b), d);
      }
    }
    close(s.way(from, to)!.metres, best.get(key(to))!);
  }
});

test('a city of bent and one-way streets: the same length as brute force, from any point to any, prepared or not', () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const roads: Road[] = [];
  const N = 12;
  const corner = (i: number, j: number): Point => [
    i * 100 + ((i * 7 + j * 3) % 5) * 9,
    j * 100 + ((i + j * 5) % 7) * 6,
  ];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      for (const [k, l] of [
        [i + 1, j],
        [i, j + 1],
      ]) {
        if (k >= N || l >= N || random() < 0.12) continue;
        // Bent in one to four places: points with just two neighbours, as most of a city's are.
        const [[ax, az], [bx, bz]] = [corner(i, j), corner(k, l)];
        const parts = 1 + Math.floor(random() * 4);
        const line: number[] = [];
        for (let p = 0; p <= parts; p++) {
          const off = p && p < parts ? (random() - 0.5) * 20 : 0;
          line.push(ax + ((bx - ax) * p) / parts + off, az + ((bz - az) * p) / parts - off);
        }
        roads.push({ line, oneWay: random() < 0.3 });
      }
    }
  }
  // A ring with a way on and off, and no crossing but that one.
  roads.push({ line: [0, -100, 50, -150, 100, -100, 50, -50, 0, -100] }, { line: [0, -100, ...corner(0, 0)] });

  const key = (p: Point) => `${p}`;
  const out = new Map<string, { to: Point; metres: number }[]>();
  const link = (a: Point, b: Point) => {
    const list = out.get(key(a)) ?? [];
    out.set(key(a), list);
    list.push({ to: b, metres: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  };
  for (const { line, oneWay } of roads) {
    for (let i = 2; i < line.length; i += 2) {
      const [a, b]: Point[] = [
        [line[i - 2], line[i - 1]],
        [line[i], line[i + 1]],
      ];
      link(a, b);
      if (!oneWay) link(b, a);
    }
  }
  const from = (start: Point) => {
    const best = new Map([[key(start), 0]]);
    const open: Point[] = [start];
    while (open.length) {
      open.sort((a, b) => best.get(key(b))! - best.get(key(a))!);
      const at = open.pop()!;
      for (const e of out.get(key(at)) ?? []) {
        const metres = best.get(key(at))! + e.metres;
        if (metres >= (best.get(key(e.to)) ?? Number.POSITIVE_INFINITY)) continue;
        best.set(key(e.to), metres);
        open.push(e.to);
      }
    }
    return best;
  };

  const [prepared, plain] = [streetsOf(roads, true), streetsOf(roads)];
  // Stopping places are of the part in which every point reaches every other.
  const all = places(plain, 0, 0, 0, 10_000);
  assert.ok(all.length > 150, `${all.length}`);
  for (let pair = 0; pair < 400; pair++) {
    const [a, b] = [all[Math.floor(random() * all.length)], all[Math.floor(random() * all.length)]];
    const metres = from(a).get(key(b))!;
    for (const s of [prepared, plain]) {
      // Told how long is too long, the same way or none.
      assert.equal(s.way(a, b, metres + 1e-6)?.metres, s.way(a, b)!.metres);
      if (metres > 0) assert.equal(s.way(a, b, metres * 0.99), undefined);
      const way = s.way(a, b)!;
      assert.ok(Math.abs(way.metres - metres) < 1e-6, `${a} to ${b}: ${way.metres} is not ${metres}`);
      let drawn = 0;
      for (let i = 2; i < way.line.length; i += 2) {
        const [p, q]: Point[] = [
          [way.line[i - 2], way.line[i - 1]],
          [way.line[i], way.line[i + 1]],
        ];
        const piece = out.get(key(p))?.find((e) => key(e.to) === key(q));
        assert.ok(piece, `${p} to ${q} is not driven`);
        drawn += piece.metres;
      }
      assert.ok(Math.abs(drawn - metres) < 1e-6, `${a} to ${b}: the line measures ${drawn}, not ${metres}`);
    }
  }
});

test('a point that is nowhere, in the streets or asked about, spoils nothing else', () => {
  const s = streetsOf([{ line: [0, 0, 100, 0, Number.NaN, 0] }, { line: [0, 0, 100, 0] }]);
  assert.equal(s.way([0, 0], [100, 0])?.metres, 100);
  assert.equal(
    s.pick(0, Number.NaN, 0, 6000, () => 0),
    undefined,
  );
});

test('places may be asked for on wide streets only, and a way says how much of it is not', () => {
  const s = streetsOf([{ line: [0, 0, 100, 0], wide: true }, { line: [100, 0, 100, 300] }]);
  for (const r of [0, 0.3, 0.7, 0.99]) assert.equal(s.pick(0, 0, 0, 500, () => r, true)![1], 0);
  assert.equal(s.narrow!(s.way([0, 0], [100, 300])!.line), 300);
  assert.equal(s.narrow!(s.way([0, 0], [100, 0])!.line), 0);
});

test('a city road of seven metres or more is wide', () => {
  const road = (width: number) => cityRoads([{ drive: true, lanes: [1, 1], line: [0, 0, 100, 0], width }])[0].wide;
  assert.deepEqual([road(14), road(7), road(6)], [true, true, undefined]);
});

test('no streets, no places', () => {
  const s = streetsOf([]);
  assert.equal(s.pick(0, 0, 0, 1000, Math.random), undefined);
  assert.equal(s.way([0, 0], [10, 10]), undefined);
  // Far from the last street there is none either.
  assert.equal(streetsOf([{ line: [0, 0, 100, 0] }]).way([0, 0], [1_000_000, 0]), undefined);
});

test('a car joins the street it is on, not the carriageway across, and only forwards on a one-way one', () => {
  // Two one-way carriageways 12 m apart with their points out of step, closed into a ring at both ends.
  const s = streetsOf([
    { line: [0, 0, 30, 0, 60, 0], oneWay: true },
    { line: [60, 0, 60, 12], oneWay: true },
    { line: [60, 12, 45, 12, 15, 12, 0, 12], oneWay: true },
    { line: [0, 12, 0, 0], oneWay: true },
  ]);
  const way = s.way([15, 0.3], [60, 0])!;
  close(way.metres, 45);
  assert.deepEqual(way.line, [15, 0, 30, 0, 60, 0]);
  // Just past the goal: all the way round, not backwards.
  close(s.way([45, 0], [30, 0])!.metres, 15 + 12 + 60 + 12 + 30);
  // A two-way street is taken either way from the middle of it.
  const two = streetsOf([{ line: [0, 0, 100, 0] }]);
  close(two.way([30, 2], [0, 0])!.metres, 30);
  close(two.way([30, 2], [100, 0])!.metres, 70);
});

test('the city file: only drivable roads, lanes give the direction, junctions survive thinning', () => {
  const road = (drive: boolean, lanes: [number, number], line: number[]) => ({ drive, lanes, line });
  const roads = cityRoads([
    road(true, [1, 0], [0, 0, 10, 0, 40, 0, 50, 0, 100, 0]), // forwards
    road(true, [0, 2], [0, 0, 100, 0]), // drawn 0 to 100, driven back
    road(true, [1, 1], [0, 0, 0, 5]), // two-way, shorter than the thinning step
    road(false, [0, 0], [0, 5, 100, 0]),
  ]);
  assert.deepEqual(roads, [
    { line: [0, 0, 40, 0, 100, 0], oneWay: true },
    { line: [100, 0, 0, 0], oneWay: true },
    { line: [0, 0, 0, 5] },
  ]);
});

test('a way carries the height of each of its points, the joined one too, where the streets have them', () => {
  const hilly = streetsOf([{ line: [0, 0, 100, 0, 100, 100], y: [0, 10, 30] }]);
  assert.deepEqual(hilly.way([50, 1], [100, 100]), {
    metres: 150,
    line: [50, 0, 100, 0, 100, 100],
    heights: [5, 10, 30],
  });
  assert.equal(streetsOf([{ line: [0, 0, 100, 0] }]).way([50, 0], [100, 0])!.heights, undefined);
});

test('thinning keeps the points where the height bends, or a ramp would be cut through', () => {
  const road = (y: number[]) =>
    cityRoads([{ drive: true, lanes: [1, 1] as [number, number], line: [0, 0, 15, 0, 30, 0, 45, 0], y }])[0];
  assert.deepEqual(road([0, 3, 3, 3]).line, [0, 0, 15, 0, 45, 0]);
  assert.deepEqual(road([0, 3, 3, 3]).y, [0, 3, 3]);
  // An even slope is one straight piece: the point 30 m on is kept, as on level ground.
  assert.deepEqual(road([0, 1, 2, 3]).line, [0, 0, 30, 0, 45, 0]);
});
