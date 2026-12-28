import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag } from '@uz3d/core';
import { flickLamps } from '../../src/vehicles/drive.ts';

test('one indicator at a time, and both together are the hazard lights until a turn is signalled', () => {
  const both = Flag.Left | Flag.Right;
  assert.equal(flickLamps(0, 'left'), Flag.Left);
  assert.equal(flickLamps(Flag.Left, 'left'), 0);
  assert.equal(flickLamps(Flag.Left, 'right'), Flag.Right);
  assert.equal(flickLamps(Flag.Lights, 'both'), Flag.Lights | both);
  assert.equal(flickLamps(Flag.Left, 'both'), both);
  assert.equal(flickLamps(Flag.Lights | both, 'both'), Flag.Lights);
  assert.equal(flickLamps(both, 'right'), Flag.Right);
  assert.equal(flickLamps(both, 'lights'), both | Flag.Lights);
  assert.equal(flickLamps(both, undefined), both);
});
