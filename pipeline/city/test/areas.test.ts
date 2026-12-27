import assert from 'node:assert/strict';
import test from 'node:test';
import { toLonLat } from '@uz3d/core';
import { type Areas, read } from '../src/areas.ts';

const at = (x: number, z: number) => {
  const { lon, lat } = toLonLat(x, z);
  return [lon, lat];
};
const feature = (type: string, coordinates: unknown, properties: Record<string, string>) =>
  JSON.stringify({ type: 'Feature', geometry: { type, coordinates }, properties });
const empty = (): Areas => ({ areas: [], trees: [] });

test('areas keep their holes, mapped trees and tree rows become points', () => {
  const out = empty();
  const square = (s: number) => [at(0, 0), at(s, 0), at(s, s), at(0, s), at(0, 0)];
  read(feature('MultiPolygon', [[square(100), square(10)]], { leisure: 'park' }), out);
  read(feature('Polygon', [square(20)], { amenity: 'parking', parking: 'underground' }), out);
  read(feature('Point', at(5, 6), { natural: 'tree' }), out);
  read(feature('LineString', [at(0, 0), at(10, 0), at(20, 0)], { natural: 'tree_row' }), out);
  assert.equal(out.areas.length, 1);
  assert.equal(out.areas[0].kind, 'grass');
  assert.deepEqual(
    out.areas[0].rings.map((r) => r.length),
    [8, 8],
  );
  assert.deepEqual(out.trees.map(Math.round), [5, 6, 0, 0, 7, 0, 14, 0]);
});

test('a canal becomes a strip of its width, one quad a segment, and a buried one nothing', () => {
  const out = empty();
  const line = [at(0, 0), at(50, 0), at(100, 0)];
  read(feature('LineString', line, { waterway: 'canal' }), out);
  read(feature('LineString', line, { waterway: 'canal', tunnel: 'yes' }), out);
  assert.equal(out.areas.length, 2);
  const zs = out.areas[0].rings[0].filter((_, i) => i % 2).map(Math.round);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [-5, 5]);
});

test('squares, markets, shop land and walking streets with an area are paved; a walking line is not', () => {
  const out = empty();
  const ring = [at(0, 0), at(50, 0), at(50, 50), at(0, 50), at(0, 0)];
  for (const tags of [
    { place: 'square' },
    { amenity: 'marketplace' },
    { landuse: 'retail' },
    { highway: 'pedestrian', area: 'yes' },
    { highway: 'pedestrian' },
    { highway: 'pedestrian', area: 'yes', tunnel: 'yes' },
    { 'area:highway': 'footway', layer: '-1' },
    { amenity: 'marketplace', location: 'underground' },
    { landuse: 'residential' },
  ] as Record<string, string>[])
    read(feature('Polygon', [ring], tags), out);
  read(feature('LineString', ring, { highway: 'pedestrian' }), out);
  assert.deepEqual(
    out.areas.map((a) => a.kind),
    ['paved', 'paved', 'paved', 'paved'],
  );
});

test('metro entrances are kept as points', () => {
  const out = empty();
  read(feature('Point', at(30, 40), { railway: 'subway_entrance' }), out);
  assert.deepEqual(out.entrances?.map(Math.round), [30, 40]);
});

test('a shop keeps its name for the sign: a brand as it writes itself, the rest in the 2026 alphabet', () => {
  const out = empty();
  read(feature('Point', [69.28, 41.31], { shop: 'supermarket', name: 'Chorsu savdo' }), out);
  read(feature('Point', [69.28, 41.31], { shop: 'car', name: 'Chevrolet', brand: 'Chevrolet' }), out);
  read(feature('Point', [69.28, 41.31], { amenity: 'pharmacy', name: 'Дори дармон' }), out);
  read(feature('Point', [69.28, 41.31], { amenity: 'school', name: 'Maktab' }), out);
  // Nothing for grown-ups: the game is open from 12.
  read(feature('Point', [69.28, 41.31], { amenity: 'bar', name: 'Bar' }), out);
  read(feature('Point', [69.28, 41.31], { shop: 'convenience;tobacco', name: 'Tamaki' }), out);
  read(feature('Point', [69.28, 41.31], { shop: 'alcohol', name: 'Vino' }), out);
  assert.deepEqual(
    out.shops?.map((s) => s[2]),
    ['Çorsu savdo', 'Chevrolet', 'Dori darmon'],
  );
  assert.deepEqual(
    out.shops?.map((s) => s[3]),
    [0, 0, 1],
  );
});

test('no sign for a name that says what a child should not be sold, whatever the shop is mapped as', () => {
  const out = empty();
  const shop = (name: string) => read(feature('Point', [69.28, 41.31], { shop: 'convenience', name }), out);
  for (const name of ['Alkomarket. Vino-Vodka', 'Shashlik i pivo', 'Silk&Wine 96', 'Кальянная', 'Sigaret', '1xbet'])
    shop(name);
  assert.equal(out.shops?.length ?? 0, 0);
  for (const name of ['Tabaka', 'Tokarniy sex', 'Bez Alkogolya', 'Vinograd', 'Beerloga', 'Winesday', 'TashKalyan'])
    shop(name);
  assert.equal(out.shops?.length, 7);
});
