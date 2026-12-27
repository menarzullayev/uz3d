import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, createJam, createSure } from '../../src/play/ask.ts';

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

test('the countdown stands with a car that cannot move, and runs for one that drives', () => {
  const jam = createJam();
  /** Ten seconds of frames at a speed; the ms the deadline moved by. */
  let now = 0;
  let x = 0;
  const run = (speed: number, pace?: number) => {
    let held = 0;
    for (let i = 0; i < 100; i++) {
      now += 100;
      x += speed / 10;
      held += jam(x, 0, now, pace);
    }
    return Math.round(held / 1000);
  };
  assert.equal(run(0, 4), 9, 'the first second is measured, the rest stands');
  assert.equal(run(20, 4), 1, 'moving again, after the second that is measured');
  assert.equal(run(2, 4), 5, 'half the pace, half the time');
  assert.equal(run(0), 0, 'a job without a pace is not the jam to hold');
});
