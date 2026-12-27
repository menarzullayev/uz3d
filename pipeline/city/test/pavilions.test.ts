import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Road } from '../src/lift.ts';
import type { Building } from '../src/merge.ts';
import { pavilions } from '../src/pavilions.ts';

// A street that runs east, 6 m wide, 3 m south of the first entrance (z grows southwards).
const road = { line: [-100, 3, 100, 3], width: 6, drive: true } as unknown as Road;
const house = { rings: [[40, -20, 60, -20, 60, 0, 40, 0]] } as unknown as Building;

test('a pavilion looks at the street and stands back from it', () => {
  assert.deepEqual(
    pavilions([0, -2], [], [road], [], () => 1),
    [[0, 1, -3.8, 0, 1]],
  );
});

test('none where a named place has its own, a house stands, or a carriageway leaves no room', () => {
  assert.deepEqual(
    pavilions([0, -2], [[1, -2, 3]], [road], [], () => 0),
    [],
  );
  assert.deepEqual(
    pavilions([50, -8], [], [road], [house], () => 0),
    [],
  );
  assert.deepEqual(
    pavilions([0, 3], [], [road], [], () => 0),
    [],
  );
});

test('two entrances side by side get one', () => {
  assert.equal(pavilions([0, -12, 3, -12], [], [road], [], () => 0).length, 1);
});
