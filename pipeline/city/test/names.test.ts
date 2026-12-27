import assert from 'node:assert/strict';
import test from 'node:test';
import { toWorld } from '@uz3d/core';
import { type Found, fromCyrillic, gather, named, newLatin } from '../src/names.ts';

const feature = (type: string, coordinates: unknown, properties: Record<string, string>) =>
  JSON.stringify({ type: 'Feature', geometry: { type, coordinates }, properties });
const street = (name: string, points: number[], ru?: string): Found => ({ name, ru, kind: 'street', points });

test('the current Latin is written in the 2026 alphabet', () => {
  assert.equal(newLatin("Bunyodkor shoh ko'chasi"), 'Bunyodkor şoh köçasi');
  assert.equal(newLatin('Chorsu, Shota Rustaveli, Gʻafur Gʼulom'), 'Çorsu, Şota Rustaveli, Ğafur Ğulom');
  assert.equal(newLatin('SHAYXONTOHUR koʻchasi'), 'ŞAYXONTOHUR köçasi');
  // The mark that kept "s" and "h" apart goes; the tutuq belgisi stays.
  assert.equal(newLatin("Is'hoqxon, Ma'rifat"), 'Ishoqxon, Maʼrifat');
  // A closing quote is not the mark of the letter before it; without an opening one the mark is.
  assert.equal(newLatin('‘Humo’ saroyi'), '‘Humo’ saroyi');
  assert.equal(newLatin("Tog' yo'li"), 'Toğ yöli');
  // A foreign name is left as it is written, and so is Cyrillic.
  assert.equal(newLatin('Cosmos showroom, Чорсу'), 'Cosmos showroom, Чорсу');
});

test('a feature gives its name in each language and its points in the city', () => {
  const metro = named(
    feature('Point', [69.28, 41.31], {
      station: 'subway',
      name: 'Космонавтлар',
      'name:uz': 'Kosmonavtlar',
      'name:en': 'Kosmonavtlar',
    }),
  );
  const { x, z } = toWorld(69.28, 41.31);
  assert.deepEqual(metro, {
    name: 'Kosmonavtlar',
    ru: 'Космонавтлар',
    en: 'Kosmonavtlar',
    kind: 'metro',
    points: [x, z],
  });
  // No Latin name at all: the one there is, spelt in the app's alphabet, and kept as the Russian one.
  const only = named(feature('Point', [69.28, 41.31], { place: 'neighbourhood', name: 'Рахат' }));
  assert.deepEqual([only?.name, only?.ru], ['Raxat', 'Рахат']);
});

test('a station is listed once under its own name, spelt as it is said', () => {
  const station = (name: string, ru: string) =>
    named(feature('Point', [69.2, 41.3], { station: 'subway', name, 'name:ru': ru })) as Found;
  const one = gather([station('Novza (Hamza)', 'Новза (Хамза)'), station('Novza', 'Новза')]);
  assert.deepEqual(
    one.map((p) => [p.name, p.ru]),
    [['Novza', 'Новза']],
  );
  assert.equal(station('Tolarik', 'Таларык').name, 'Tolariq');
  assert.equal(station('Qipchok', 'Кипчак').name, 'Qipçoq');
});

test('what is not looked for by name is left out', () => {
  const at = [69.28, 41.31];
  const line = [at, [69.281, 41.31]];
  assert.equal(named(feature('LineString', line, { highway: 'footway', name: 'x' })), undefined);
  assert.equal(named(feature('Point', at, { highway: 'bus_stop', name: 'x' })), undefined);
  assert.equal(named(feature('LineString', line, { highway: 'residential' })), undefined);
  assert.equal(named(feature('Point', at, { shop: 'bakery', name: 'x' })), undefined);
  assert.equal(named(feature('LineString', line, { highway: 'pedestrian', name: 'x' }))?.kind, 'street');
  const ground = feature('Polygon', [[...line, at]], { highway: 'pedestrian', area: 'yes', name: 'x' });
  assert.equal(named(ground)?.kind, 'street');
});

test('pieces of one street are one place; the same name far away is another; known places come first', () => {
  const places = gather([
    street('Bog köçasi', [0, 0, 200, 0]),
    street('Bog köçasi', [200, 0, 400, 0], 'улица Сад'),
    street('Bog köçasi', [5000, 0, 5100, 0]),
    { name: 'Çorsu', kind: 'metro', points: [10, 10] },
  ]);
  // Further than a street may break, though in squares side by side.
  assert.equal(gather([street('a', [0, 0]), street('a', [599, 599])]).length, 2);
  assert.deepEqual(
    places.map((p) => [p.kind, p.x, p.ru]),
    [
      ['metro', 10, undefined],
      ['street', 200, 'улица Сад'],
      ['street', 5000, undefined],
    ],
  );
});

test('a name mapped in Cyrillic only is written in the alphabet of the app', () => {
  assert.equal(fromCyrillic('улица Иттифок'), 'Ittifok köçasi');
  assert.equal(fromCyrillic('1-й проезд Мансурова'), 'Mansurova 1-tor köçasi');
  assert.equal(fromCyrillic('Бахмал тупик'), 'Baxmal berk köçasi');
  assert.equal(fromCyrillic('Чиланзар кўчаси'), 'Çilanzar köçasi');
  assert.equal(fromCyrillic('Учтепинский район'), 'Uçtepa tumani');
  assert.equal(fromCyrillic('Ёшлик боғи, Ешил'), 'Yoşlik boği, Yeşil');
  assert.equal(fromCyrillic('ГАЗ-24'), 'GAZ-24');
});

test('a suburb is no district, and a language mark in a name is dropped', () => {
  const one = (tags: object) =>
    named(JSON.stringify({ properties: tags, geometry: { type: 'Point', coordinates: [69.28, 41.31] } }));
  assert.equal(one({ place: 'suburb', name: 'Chilonzor' })?.kind, 'mahalla');
  assert.equal(one({ place: 'district', name: 'Chilonzor tumani' })?.kind, 'district');
  assert.equal(one({ tourism: 'museum', name: 'uz:Galereya' })?.name, 'Galereya');
  assert.equal(one({ tourism: 'museum', name: "Sho'r ул. Мирзо" })?.name, 'Şör Mirzo köçasi');
});
