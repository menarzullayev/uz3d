import assert from 'node:assert/strict';
import test from 'node:test';
import { fold } from '@uz3d/i18n';
import { openOnce } from '../../src/ui/open.ts';
import { findCity, findPlaces, labelled, readCity } from '../../src/ui/places.ts';
import { boundsOf, fromOverview, tileStreets } from '../../src/ui/roads.ts';
import { centred, firstView, zoomed } from '../../src/ui/view.ts';
import { createWaypoint, type Spot } from '../../src/ui/waypoint.ts';

test('a name is found however it is typed', () => {
  for (const typed of ['chorsu', 'Çorsu', 'чорсу', 'Chorsu bazaar', 'базар Чорсу'.split(' ')[1]])
    assert.ok(
      findPlaces(typed, 0, 0).some((p) => p.code === 'chorsu-bazaar'),
      typed,
    );
  assert.equal(fold('Koʻkaldoş'), 'kokaldos');
  assert.equal(fold("Ko'kaldosh"), 'kokaldos');
  assert.equal(fold('Ҳақиқий Ғишт'), 'хакикии гишт');
  assert.ok(findPlaces('Toshkent', 0, 0).length);
  assert.equal(findPlaces('zzz', 0, 0).length, 0);
});

test('the nearest comes first and the hidden gates are never listed', () => {
  const all = findPlaces('', 0, 0);
  assert.ok(all.every((p) => p.kind === 'sight'));
  assert.deepEqual(
    all.map((p) => p.metres),
    all.map((p) => p.metres).sort((a, b) => a - b),
  );
  assert.equal(findPlaces('', 0, 0, () => false).length, 0);
});

test('the way to a mark follows the streets and the mark goes when it is reached', () => {
  const shown: [Spot | undefined, readonly number[] | undefined][] = [];
  const streets = [
    { p: [0, 0, 100, 0], width: 8 },
    { p: [100, 0, 100, 100], width: 8 },
  ];
  const waypoint = createWaypoint(
    () => streets,
    (target, route) => shown.push([target, route]),
  );
  waypoint.set([100, 100], 0, 0);
  assert.deepEqual(shown.at(-1)![1]!.slice(-4), [100, 0, 100, 100]);
  waypoint.move(1, 10, 0);
  assert.equal(shown.length, 1);
  waypoint.move(1.5, 20, 0);
  assert.equal(shown.length, 2);
  waypoint.move(0.1, 100, 90);
  assert.equal(waypoint.target, undefined);
  assert.deepEqual(shown.at(-1), [undefined, undefined]);
});

test('a city with no streets yet still shows the mark', () => {
  let route: readonly number[] | undefined = [1];
  createWaypoint(
    () => [],
    (_, r) => (route = r),
  ).set([5, 5], 0, 0);
  assert.equal(route, undefined);
});

test('a tapped mark moves to where its road ends, and none is left where the car already is', () => {
  const streets = [{ p: [0, 0, 100, 0], width: 8 }];
  const waypoint = createWaypoint(
    () => streets,
    () => {},
  );
  assert.equal(waypoint.set([100, 80], 0, 0), true);
  assert.deepEqual(waypoint.target, [100, 0]);
  assert.equal(waypoint.set([50, 10], 0, 0, 160), false);
  assert.equal(waypoint.target, undefined);
  assert.deepEqual(waypoint.route, []);
});

test('a second press while a window is being fetched opens nothing more', async () => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelector: () => null } });
  let opened = 0;
  const fetch = () => new Promise<void>((done) => setTimeout(done, 5));
  await Promise.all([openOnce(fetch, () => opened++), openOnce(fetch, () => opened++)]);
  assert.equal(opened, 1);
  await openOnce(fetch, () => opened++);
  assert.equal(opened, 2);
});

test('a mark tapped far from every main road stays where it was tapped', () => {
  const waypoint = createWaypoint(
    () => [{ p: [0, 0, 100, 0], width: 16 }],
    () => {},
  );
  waypoint.set([100, 500], 0, 0);
  assert.deepEqual(waypoint.target, [100, 500]);
  assert.ok(waypoint.route.length);
});

test('the overview file and a tile give streets in city metres', () => {
  assert.deepEqual(fromOverview({ format: 1, unit: 4, roads: [[0, 10, -5, 1, 0, 0, 2]] }), [
    { p: [40, -20, 44, -20, 44, -12], width: 30 },
  ]);
  const road = (lanes: [number, number]) => ({ line: [0, 1, 2, 3], width: 7, lanes });
  const tile = { roads: [road([1, 1]), road([0, 0])] } as unknown as Parameters<typeof tileStreets>[2];
  assert.deepEqual(tileStreets(256, -256, tile), [{ width: 7, p: [256, -255, 258, -253] }]);
});

test('a small city is seen whole, a large one around the car, and the view never leaves it', () => {
  const small = boundsOf([{ p: [-2000, -2000, 2000, 2000], width: 8 }]);
  assert.deepEqual(firstView(small, { x: 1500, z: 0 }), { x: 0, z: 0, span: 4000 });
  const large = { minX: 0, minZ: 0, maxX: 30_000, maxZ: 20_000 };
  const first = firstView(large, { x: 100, z: 10_000 });
  assert.deepEqual(first, { x: 2000, z: 10_000, span: 4000 });
  assert.equal(zoomed(first, 0.01, large).span, 400);
  assert.deepEqual(zoomed(first, 100, large), { x: 15_000, z: 10_000, span: 30_000 });
  assert.deepEqual(centred(first, 99_999, -5, large), { x: 28_000, z: 2000, span: 4000 });
});

test('a station is found by its name, and nothing typed lists sights only', () => {
  assert.ok(findPlaces('Чиланзар', 0, 0).some((p) => p.kind === 'metro'));
  assert.ok(findPlaces('', 0, 0).every((p) => p.kind === 'sight'));
});

const FILE = {
  places: [
    { name: 'Yunusobod tumani', ru: 'Юнусабадский район', kind: 'district', x: 0, z: -9000 },
    { name: 'Çorsu köçasi', en: 'Chorsu Street', kind: 'street', x: 10, z: 10 },
    { name: 'Novza', kind: 'metro', x: 0, z: 0 },
    { name: 'broken', kind: 'street', x: 'no', z: 0 },
    { name: 5, kind: 'street', x: 0, z: 0 },
  ],
};

test("the city's places come in the page's language, without the stations and what is broken", () => {
  assert.deepEqual(
    readCity(FILE, 'uz').map((p) => p.name),
    ['Yunusobod tumani', 'Çorsu köçasi'],
  );
  assert.equal(readCity(FILE, 'ru')[0].name, 'Юнусабадский район');
  assert.equal(readCity(FILE, 'uz-cyrl')[1].name, 'Чорсу кўчаси');
  assert.equal(readCity(FILE, 'en')[1].name, 'Chorsu Street');
  for (const bad of [undefined, {}, { places: 'x' }]) assert.deepEqual(readCity(bad, 'uz'), []);
});

test('they are found in any script, in the order of the file, and only when something is typed', () => {
  const city = readCity(FILE, 'en');
  for (const typed of ['chorsu', 'Çorsu', 'чорсу', 'ko‘cha', 'кўча'])
    assert.equal(findCity(city, typed, 0, 0)[0]?.name, 'Chorsu Street', typed);
  assert.equal(findCity(city, 'юнусаб', 0, 0).length, 1);
  assert.equal(findCity(city, '', 0, 0).length, 0);
  assert.equal(findCity(city, 'o', 0, 0, () => true, 1)[0].kind, 'district');
});

test('a name is written only near enough, and never over another or over the edge', () => {
  const at = (x: number, z: number): [number, number] => [x, z];
  const width = () => 40;
  const street = { kind: 'street' as const, name: 'a', x: 100, z: 100 };
  assert.equal(labelled([street], 5000, 360, at, width).length, 0);
  assert.equal(labelled([street], 1000, 360, at, width).length, 1);
  const two = [street, { ...street, name: 'b', x: 120 }, { ...street, name: 'c', x: 200 }];
  assert.deepEqual(
    labelled(two, 1000, 360, at, width).map((l) => l.name),
    ['a', 'c'],
  );
  assert.equal(labelled([{ ...street, x: 5 }], 1000, 360, at, width).length, 0);
  assert.equal(labelled([street], 1000, 360, at, width, [[90, 80, 110, 90]]).length, 0);
});

test('what the game already has at that spot is not listed twice', () => {
  const [theatre] = findPlaces('Navoiy teatri', 0, 0);
  const same = { places: [{ name: 'Navoiy Teatri', kind: 'theatre', x: theatre.x + 20, z: theatre.z }] };
  assert.equal(readCity(same, 'uz').length, 0);
});
