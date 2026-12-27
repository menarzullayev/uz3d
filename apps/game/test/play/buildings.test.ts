// The city's buildings are read tile by tile, as players stand by them.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { packIndex } from '@uz3d/core/tile';
import { cityBuildings } from '../../src/play/buildings.ts';

const assets = mkdtempSync(path.join(tmpdir(), 'uz3d-buildings-'));
after(() => rmSync(assets, { recursive: true, force: true }));
mkdirSync(path.join(assets, 'city', 'test-1', 'logic'), { recursive: true });
const tile = (name: string, buildings: unknown[]) =>
  writeFileSync(path.join(assets, 'city', 'test-1', 'logic', `${name}.json`), JSON.stringify({ buildings }));
const square = (id: string, x: number, z: number) => ({
  id,
  outline: [x, z, x + 10, z, x + 10, z + 10, x, z + 10],
  height: 9,
  base: 0,
});
writeFileSync(
  path.join(assets, 'city', 'manifest.json'),
  JSON.stringify({
    format: 1,
    version: 'test-1',
    created: '2027-01-01T00:00:00Z',
    sources: [],
    layers: {},
    // 0/9_9 is listed but its file is missing.
    logic: ['0/0_0', '0/1_0', '0/9_9', '0/8_8', '0/20_0'],
  }),
);
// Its centre is in the next tile, but its wall comes 20 m into this one.
tile('1_0', [{ id: 'w1', outline: [-20, 100, 120, 100, 120, 110, -20, 110], height: 9, base: 0 }]);
tile('0_0', [square('w2', 10, 10)]);
tile('8_8', [square('w3', 50, 50)]);
// A wall 500 m long: its first corner is far from its other end.
tile('20_0', [{ id: 'w4', outline: [-120, 100, 380, 100, 380, 110, -120, 110], height: 9, base: 0 }]);

test('the nearest building is found in world metres, also from across a tile border', () => {
  const city = cityBuildings(assets);
  assert.equal(city.get('w2'), undefined, 'nobody has been there yet');
  const b = city.nearest(230, 105);
  assert.equal(b?.id, 'w1');
  assert.deepEqual(b.outline.slice(0, 2), [236, 100]);
  assert.equal(city.get('w1'), b);
  assert.equal(city.nearest(12, 40)?.id, 'w2');
  assert.equal(city.nearest(-4000, 0), undefined, 'no tiles there');
  assert.equal(city.nearest(150, 40), undefined, 'none within reach');
});

test('the least of those round a point is found, and known afterwards', () => {
  const city = cityBuildings(assets);
  assert.equal(city.least(230, 105, (b) => (b.id === 'w2' ? 0 : undefined))?.id, 'w2');
  assert.equal(city.get('w2')?.id, 'w2');
  assert.equal(
    city.least(-4000, 0, () => 0),
    undefined,
  );
  assert.equal(
    city.least(230, 105, () => undefined),
    undefined,
  );
});

test('a very long building is found at its far end', () => {
  assert.equal(cityBuildings(assets).nearest(20 * 256 + 370, 90)?.id, 'w4');
});

test('owned buildings are found wherever they stand', async () => {
  const city = cityBuildings(assets);
  await city.find(['w3', 'gone']);
  assert.deepEqual(city.get('w3')?.outline.slice(0, 2), [8 * 256 + 50, 8 * 256 + 50]);
  assert.equal(city.get('gone'), undefined);
});

test('a city told by an index is read the same way, and every logic tile is looked through', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'uz3d-indexed-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'city', 'test-2', 'logic'), { recursive: true });
  const { grid, layers, bytes } = packIndex({ terrain: { '0/0_0': 512, '0/3_1': 512 } });
  const about = { version: 'test-2', created: '2027-01-01T00:00:00Z', sources: [] };
  writeFileSync(path.join(dir, 'city', 'manifest.json'), JSON.stringify({ format: 2, ...about, grid, layers }));
  writeFileSync(path.join(dir, 'city', 'test-2', 'index.bin'), bytes);
  writeFileSync(
    path.join(dir, 'city', 'test-2', 'logic', '0_0.json'),
    JSON.stringify({ buildings: [square('w5', 5, 5)] }),
  );
  writeFileSync(
    path.join(dir, 'city', 'test-2', 'logic', '3_1.json'),
    JSON.stringify({ buildings: [square('w6', 9, 9)] }),
  );
  const city = cityBuildings(dir);
  assert.equal(city.nearest(10, 10)?.id, 'w5');
  await city.find(['w6']);
  assert.equal(city.get('w6')?.id, 'w6');
});
