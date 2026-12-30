// The registry entries in the repository must match cars.json: one per vehicle, valid, with its source and its files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { assetEntry } from '@uz3d/core/assets';
import { fleetFile, heroFile } from './model.mjs';

const read = (file) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, file), 'utf8'));
const SPEC = read('cars.json');
const entry = (code) => assetEntry.parse(read(`../../assets/registry/${code}.json`));

test('every vehicle is in the asset registry', () => {
  const codes = Object.entries(SPEC).map(([key, s]) => `${s.bus ? 'bus' : 'car'}-${key}`);
  const files = fs
    .readdirSync(path.join(import.meta.dirname, '../../assets/registry'))
    .filter((f) => /^(car|bus)-.*\.json$/.test(f));
  assert.deepEqual(files.sort(), [...codes, 'car-fleet'].map((c) => `${c}.json`).sort());

  for (const [i, [key, spec]] of Object.entries(SPEC).entries()) {
    const e = entry(codes[i]);
    assert.equal(e.code, codes[i]);
    assert.equal(e.name.uz, spec.name);
    assert.deepEqual(e.source, [SPEC[spec.from ?? key].source], key);
    assert.equal(e.files.low[0].path, `cars/${heroFile('low', key, spec)}`);
    assert.equal(e.files.high[0].path, `cars/${heroFile('high', key, spec)}`);
    assert.ok(e.files.low[0].triangles < e.files.high[0].triangles, `${key}: the phone model is not lighter`);
  }
  for (const name of ['vehicles.json', 'fleet-far.glb', 'fleet.glb', 'plates-4096.ktx2'])
    assert.ok(
      entry('car-fleet').files.high.some((f) => f.path === `cars/${fleetFile(name)}`),
      name,
    );
});
