import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Flag, Gesture } from '@uz3d/core';
import { createHorn, createOthersHorns, HEARD, LONGEST } from '../../src/audio/horn.ts';

const seconds = (horn: ReturnType<typeof createHorn>, s: number, driving = true) => {
  let sounded = 0;
  for (let t = 0; t < s - 0.001; t += 0.1) if (horn.step(0.1, driving)) sounded += 0.1;
  return Math.round(sounded * 10) / 10;
};

test('it sounds while held, falls silent when leant on, and blows again once let go', () => {
  const horn = createHorn();
  horn.press();
  assert.equal(seconds(horn, 1), 1);
  assert.ok(seconds(horn, 10) < LONGEST);
  assert.equal(seconds(horn, 1), 0);
  horn.release();
  assert.equal(seconds(horn, 0.1), 0);
  // pressed and let go between two frames
  horn.press();
  horn.release();
  assert.ok(seconds(horn, 1) >= 0.2);
  horn.press();
  assert.equal(seconds(horn, 1), 1);
});

test('a press with no finger to hold is a short blow; nothing sounds out of the car, nor after getting back in', () => {
  const horn = createHorn();
  horn.blow();
  const long = seconds(horn, 3);
  assert.ok(long >= 0.6 && long <= 0.7, `${long}`);
  horn.blow();
  assert.equal(seconds(horn, 1, false), 0);
  assert.equal(seconds(horn, 1), 0);
});

test('the nearest horn is the loudest, a far one and a silent car are not heard, one never let go is given up', () => {
  const others = createOthersHorns();
  const car = (id: number, x: number, flags: number = Flag.Horn) => ({ id, x, z: 0, flags });
  assert.equal(others([car(1, HEARD / 2), car(2, HEARD / 4)], 0, 0, 0.1), 0.75);
  assert.equal(others([car(1, HEARD + 1), car(2, 0, Flag.Brake)], 0, 0, 0.1), 0);
  // somebody on foot who bows or sits is not honking
  assert.equal(others([car(4, 0, Flag.OnFoot | Gesture.Bow), car(5, 0, Flag.OnFoot | Gesture.Sit)], 0, 0, 0.1), 0);
  for (let i = 0; i < 40; i++) others([car(3, 0)], 0, 0, 0.1);
  assert.equal(others([car(3, 0)], 0, 0, 0.1), 0);
  others([car(3, 0, 0)], 0, 0, 0.1);
  assert.equal(others([car(3, 0)], 0, 0, 0.1), 1);
});
