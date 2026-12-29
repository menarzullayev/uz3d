import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BURSTS, dice, program, speeds } from '../../src/landmarks/fireworks.ts';

test('the show of a day is the same for everybody, and another one the next day', () => {
  assert.deepEqual(program(20000, 240, false, 'a'), program(20000, 240, false, 'a'));
  assert.notDeepEqual(program(20000, 240, false, 'a'), program(20001, 240, false, 'a'));
});

test('every kind of burst comes, all within the show, and the great star ends it', () => {
  const shots = program(20000, 240, false, 'a');
  assert.equal(new Set(shots.map((s) => s.burst)).size, BURSTS.length);
  assert.ok(shots.every((s, i) => s.at + s.rise < 237 && (i === 0 || s.at >= shots[i - 1].at)));
  assert.equal(shots.at(-1)?.burst, 'crown');
  assert.ok(shots.filter((s) => s.burst === 'fountain').every((s) => s.y === 0 && s.at >= 210));
});

/** How many bursts hang at once over one place, over the middle of the show; a burst is seen some 2.5 s. */
const atOnce = (big: boolean, lasts: number) => {
  const shots = program(20000, lasts, big, 'a');
  let sum = 0;
  let count = 0;
  for (let t = 70; t < lasts - 35; t += 0.5, count++)
    sum += shots.filter((s) => s.site === 0 && t >= s.at + s.rise && t < s.at + s.rise + 2.5).length;
  return sum / count;
};

test('three to five bursts hang at once over each place, six to nine on a holiday', () => {
  const [day, holiday] = [atOnce(false, 240), atOnce(true, 480)];
  assert.ok(day >= 3 && day <= 5, `${day} on a day`);
  assert.ok(holiday >= 6 && holiday <= 9, `${holiday} on a holiday`);
});

test('the flag look keeps to the colours of the flag, the gold bursts aside', () => {
  const gold = ['willow', 'palm', 'fountain', 'crown'];
  assert.ok(program(20000, 240, false, 'b').every((s) => s.colour < 4 || gold.includes(s.burst)));
});

test('a weak device flies fewer stars', () => {
  for (const burst of ['peony', 'ring', 'star', 'palm'] as const)
    assert.ok(speeds(burst, dice(1), undefined, undefined, 0.35).length <= speeds(burst, dice(1)).length / 2, burst);
});

test('the star has eight points, and is drawn in the plane it is given', () => {
  const points = speeds('star', dice(1), [1, 0, 0], [0, 1, 0]);
  const turn = Math.PI / 4;
  for (const [x, y, z] of points) {
    assert.ok(z === 0, `${z} out of the plane`);
    const [rx, ry] = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    assert.ok(
      points.some(([px, py]) => Math.hypot(px - rx, py - ry) < 0.01),
      `${x}, ${y} turned by an eighth is not on the star`,
    );
  }
});
