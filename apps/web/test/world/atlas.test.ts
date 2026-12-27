import assert from 'node:assert/strict';
import test from 'node:test';
import { atlas, FACADES, PLAIN, SIZE } from '../../src/world/atlas.ts';

const data = atlas();
const pixel = (name: (typeof FACADES)[number], x: number, y: number) => {
  const at = ((FACADES.indexOf(name) * SIZE + Math.floor(y * SIZE)) * SIZE + Math.floor(x * SIZE)) * 4;
  return { red: data[at], glass: data[at + 1] };
};

test('every kind with windows has glass where a window is and wall at the corners', () => {
  assert.equal(data.length, SIZE * SIZE * 4 * FACADES.length);
  for (const name of FACADES) {
    const corner = pixel(name, 0.01, 0.99);
    assert.equal(corner.glass, 0, name);
  }
  for (const name of ['house', 'khrushchevka', 'panel', 'tower', 'office', 'shop'] as const)
    assert.equal(pixel(name, 0.4, 0.5).glass, 255, name);
  assert.deepEqual(pixel('plain', 0.4, 0.5), { red: PLAIN, glass: 0 });
  assert.ok(pixel('garage', 0.5, 0.3).red < PLAIN);
});
