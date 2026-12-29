import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../src/pace.ts';

test('half rate above 45 ms, full again below 22.5, and never twice within five seconds', () => {
  const pace = createPace();
  assert.equal(pace(44, 0), false);
  assert.equal(pace(46, 100), true);
  assert.equal(pace(5, 5000), true, 'held');
  assert.equal(pace(23, 5100), true, 'not yet fast enough');
  assert.equal(pace(22, 5200), false);
  assert.equal(pace(60, 6000), false, 'held');
  assert.equal(pace(60, 10_200), true);
});
