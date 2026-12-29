import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../src/pace.ts';

test('half rate above 20 ms, full again below 14, and never twice within five seconds', () => {
  const pace = createPace();
  assert.equal(pace(19, 0), false);
  assert.equal(pace(21, 100), true);
  assert.equal(pace(5, 5000), true, 'held');
  assert.equal(pace(15, 5100), true, 'not yet fast enough');
  assert.equal(pace(13, 5200), false);
  assert.equal(pace(30, 6000), false, 'held');
  assert.equal(pace(30, 10_200), true);
});
