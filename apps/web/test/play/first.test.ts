import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIVE_FIRST, stageOf } from '../../src/play/first.ts';

test('a newcomer drives first, then takes a passenger, and only the paid see the rest', () => {
  assert.equal(stageOf('job', false, 0), 'drive');
  assert.equal(stageOf('job', false, DRIVE_FIRST - 1), 'drive');
  assert.equal(stageOf('job', false, DRIVE_FIRST), 'first');
  assert.equal(stageOf('job', true, 0), 'first', 'a running job is not hidden behind the driving lesson');
  for (const step of ['find', 'photo', undefined]) assert.equal(stageOf(step, false, 0), 'all');
});
