import assert from 'node:assert/strict';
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
