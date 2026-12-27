// The walk data that players load must be the data of the models that are built.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { places } from '../places.mjs';

test('every place file matches the specs its models are built from', async () => {
  const folder = path.join(import.meta.dirname, '../../../assets/places');
  const all = await places();
  assert.deepEqual(fs.readdirSync(folder).sort(), all.map((p) => `${p.code}.json`).sort(), 'run node places.mjs');
  for (const place of all)
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(folder, `${place.code}.json`), 'utf8')),
      place,
      `${place.code}: run node places.mjs`,
    );
});
