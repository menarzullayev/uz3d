import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PLACES } from '../../core/src/rules/explore.ts';
import { isKey, type Key, translate } from '../src/index.ts';

test('every place the game can discover has a name and a story', () => {
  const missing = PLACES.flatMap((p) => [`place.${p.code}`, `story.${p.code}`]).filter((key) => !isKey(key));
  assert.deepEqual(missing, []);
});

// stories.md: the places whose story was written from a page, and the pages
const sourced = [
  ...readFileSync(new URL('../stories.md', import.meta.url), 'utf8').matchAll(/^- `([a-z0-9-]+)`: https:\/\//gm),
].map((m) => m[1] as string);
// the only fact found was about pulled-down homes: the old neutral line stays
const PLAIN = ['tashkent-city'];

test('a written story fits the box it is read in', () => {
  const long = sourced.flatMap((code) =>
    (['uz', 'ru', 'en'] as const)
      .map((lang) => `${lang} ${code} ${translate(lang, `story.${code}` as Key)}`)
      .filter((line) => line.length > 260),
  );
  assert.deepEqual(long, []);
});

test('every sight and old gate says where the facts of its story come from', () => {
  const bare = PLACES.filter((p) => p.kind !== 'metro' && !sourced.includes(p.code)).map((p) => p.code);
  assert.deepEqual(bare, PLAIN);
});
