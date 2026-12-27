import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, createSure } from '../../src/play/ask.ts';

test('what loses something takes two presses of the same thing, soon after each other', () => {
  const sure = createSure(4000);
  assert.equal(sure.press(7, 1000), false);
  assert.equal(sure.armed(7, 2000), true);
  assert.equal(sure.press(8, 2000), false, 'another thing asks anew');
  assert.equal(sure.press(7, 3000), false, 'and the first is forgotten');
  assert.equal(sure.press(7, 7000), false, 'too late');
  assert.equal(sure.press(7, 7500), true);
  assert.equal(sure.armed(7, 7500), false, 'done: the next press asks again');
});

test('the time left reads as minutes and seconds', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(9), '0:09');
  assert.equal(clock(1292), '21:32');
});
