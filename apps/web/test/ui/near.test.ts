import assert from 'node:assert/strict';
import test from 'node:test';
import { isKey } from '@uz3d/i18n';
import { CATEGORIES, nearby } from '../../src/ui/near.ts';

const seen = (id: number, x: number, kind: string, code?: string) =>
  ({ id, x, z: 0, look: { name: `n${id}`, kind, code } }) as unknown as Parameters<typeof nearby>[0][number];

test('only players are listed, nearest first, guests without a code', () => {
  assert.deepEqual(
    nearby([seen(1, 40, 'player', 'AB'), seen(2, 5, 'walker'), seen(3, 3, 'player'), seen(4, 1, 'parked', 'CD')], 0, 0),
    [
      { id: 3, name: 'n3', code: undefined, metres: 3 },
      { id: 1, name: 'n1', code: 'AB', metres: 40 },
    ],
  );
});

test('every report category has its words', () => {
  for (const c of CATEGORIES) assert.ok(isKey(`near.category.${c}`), c);
});
