import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import type { JobKind } from '@uz3d/core/rules/jobs';
import { isKey } from '@uz3d/i18n';

// The play screen builds its keys from a job's kind and state, so a missing one shows as raw text to the player.
const EVERY = ['offered', 'accepted', 'picked_up', 'done', 'cancelled', 'expired', 'too-late', 'too-fast'];
const ALSO: Record<JobKind, string[]> = { taxi: [], delivery: ['broken'], bus: [], race: ['missed-start'] };

test('every state and failure of every job has a text', () => {
  const missing = Object.entries(ALSO)
    .flatMap(([kind, also]) => [...EVERY, ...also, 'ask'].map((state) => `play.${kind}.${state}`))
    .filter((key) => !isKey(key));
  assert.deepEqual(missing, []);
});

test('every refusal the rules can send has a text', () => {
  const folder = new URL('../../../../packages/core/src/rules/', import.meta.url);
  const codes = readdirSync(folder).flatMap((file) => {
    // friends answer with the bare code, which the caller turns into a refusal
    const said =
      file === 'social.ts'
        ? /(?:refuse\(|code: |return |why = |\? | : )'([a-z-]+)'/g
        : /(?:refuse\(|'refused', code: )'([a-z-]+)'/g;
    return [...readFileSync(new URL(file, folder), 'utf8').matchAll(said)].map((m) => m[1]);
  });
  assert.ok(codes.length > 5, 'the search for refusals no longer finds them');
  assert.deepEqual(
    [...new Set(codes)].filter((c) => !isKey(`play.refused.${c}`)),
    [],
  );
});
