import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BURSTS, dice, program, speeds } from '../../src/landmarks/fireworks.ts';

test('the show of a day is the same for everybody, and another one the next day', () => {
  assert.deepEqual(program(20000, 240, false, 'a'), program(20000, 240, false, 'a'));
  assert.notDeepEqual(program(20000, 240, false, 'a'), program(20001, 240, false, 'a'));
});

test('every kind of burst comes, all within the show, and it ends in a volley', () => {
  const shots = program(20000, 240, false, 'a');
  assert.equal(new Set(shots.map((s) => s.burst)).size, BURSTS.length);
  assert.ok(shots.every((s, i) => s.at + s.rise < 240 && (i === 0 || s.at >= shots[i - 1].at)));
  const last = shots.filter((s) => s.at >= 218).length / 16;
  const before = shots.filter((s) => s.at < 218).length / 218;
  assert.ok(last > before * 3, `${last} a second at the end, ${before} before`);
  assert.ok(program(20000, 480, true, 'a').length > shots.length * 2, 'a holiday has more');
});

test('the flag look keeps to the colours of the flag', () => {
  assert.ok(program(20000, 240, false, 'b').every((s) => s.colour < 4 || s.burst === 'willow'));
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
