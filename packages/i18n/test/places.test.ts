import assert from 'node:assert/strict';
import test from 'node:test';
import { PLACES } from '../../core/src/rules/explore.ts';
import { isKey } from '../src/index.ts';

test('every place the game can discover has a name and a story', () => {
  const missing = PLACES.flatMap((p) => [`place.${p.code}`, `story.${p.code}`]).filter((key) => !isKey(key));
  assert.deepEqual(missing, []);
});
