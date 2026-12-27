import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tileStreets } from '../../src/ui/roads.ts';
import { createStreet, ownNames, spelt, streetAt } from '../../src/ui/street.ts';

// one street north to south through (0, 0), another across it
const streets = [
  { name: 'Bobur köçasi', width: 12, p: [0, -100, 0, 100] },
  { name: 'Şota Rustaveli köçasi', width: 12, p: [-100, 0, 100, 0] },
];
const NORTH = 0;
const EAST = Math.PI / 2;

test('the street is the one the car drives along, not the one it crosses', () => {
  assert.equal(streetAt(streets, 2, 0, NORTH), 'Bobur köçasi');
  assert.equal(streetAt(streets, 0, 2, EAST), 'Şota Rustaveli köçasi');
  assert.equal(streetAt(streets, 0, 2, EAST + Math.PI), 'Şota Rustaveli köçasi');
  // off every road, and on one the map has no name for
  assert.equal(streetAt(streets, 40, 40, NORTH), undefined);
  assert.equal(streetAt([{ width: 12, p: [0, -100, 0, 100] }], 0, 0, NORTH), undefined);
});

test('a name is told once, when the street has held for a second', () => {
  const tell = createStreet();
  assert.equal(tell('A', 0.5), undefined);
  assert.equal(tell('A', 0.6), 'A');
  assert.equal(tell('A', 5), undefined);
  // a moment on another at a crossing, or on none: nothing new, also on the way back
  assert.equal(tell('B', 0.5), undefined);
  assert.equal(tell(undefined, 9), undefined);
  assert.equal(tell('A', 9), undefined);
  assert.equal(tell('B', 0.7), undefined);
  assert.equal(tell('B', 0.7), 'B');
});

test('the name is spelt as on the big map', () => {
  const list = {
    places: [
      { kind: 'street', name: 'Bobur köçasi', ru: 'улица Бабура', en: 'Babur Street' },
      { kind: 'park', name: 'Bobur köçasi', ru: 'парк' },
    ],
  };
  assert.equal(spelt('Bobur köçasi', 'ru', ownNames(list, 'ru')), 'улица Бабура');
  assert.equal(spelt('Bobur köçasi', 'en', ownNames(list, 'en')), 'Babur Street');
  assert.equal(spelt('Bobur köçasi', 'uz-cyrl', ownNames(list, 'uz-cyrl')), 'Бобур кўчаси');
  assert.equal(spelt('Yangi köça', 'ru', ownNames(undefined, 'ru')), 'Yangi köça');
});

test('a tile without names gives streets without them', () => {
  const road = { line: [0, 0, 1, 1], width: 8, lanes: [1, 1] };
  const tile = { roads: [road, { ...road, name: 'Bobur köçasi' }] } as never;
  assert.deepEqual(
    tileStreets(0, 0, tile).map((s) => s.name),
    [undefined, 'Bobur köçasi'],
  );
});
