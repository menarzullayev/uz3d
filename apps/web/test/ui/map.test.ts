import assert from 'node:assert/strict';
import test from 'node:test';
import { fold } from '@uz3d/i18n';
import { openOnce } from '../../src/ui/open.ts';
import { findPlaces } from '../../src/ui/places.ts';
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
  const waypoint = createWaypoint(streets, (target, route) => shown.push([target, route]));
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
  createWaypoint([], (_, r) => (route = r)).set([5, 5], 0, 0);
  assert.equal(route, undefined);
});

test('a tapped mark moves to where its road ends, and none is left where the car already is', () => {
  const streets = [{ p: [0, 0, 100, 0], width: 8 }];
  const waypoint = createWaypoint(streets, () => {});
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
