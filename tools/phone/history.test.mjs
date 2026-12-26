import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { append, judge, read, week, weekly } from './history.mjs';

const run = (fps, extra = {}) => ({
  date: '2026-12-28T10:00:00Z',
  commit: 'abc1234',
  device: 'A5',
  tier: 'low',
  screen: '360x730@2',
  frames: 240,
  fps,
  ok: 1,
  ...extra,
});

test('a run survives the file', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-phone-')), 'history.csv');
  assert.deepEqual(read(file), []);
  append(file, run(41.5, { device: 'Redmi, A5' }));
  append(file, run(40));
  const [a, b] = read(file);
  assert.equal(a.device, 'Redmi  A5'); // a comma would shift every later column
  assert.equal(a.commit, 'abc1234');
  assert.equal(b.fps, 40);
  fs.rmSync(path.dirname(file), { recursive: true });
});

test('slower than the floor or than usual is a warning', () => {
  const history = [run(48), run(50), run(52), run(20, { ok: 0 }), run(99, { tier: 'high' })];
  assert.deepEqual(judge(history, run(46)), { warnings: [], ok: 1 });
  const drop = judge(history, run(44));
  assert.match(drop.warnings.join(), /12% slower than usual \(50/);
  assert.equal(drop.ok, 0); // or the drop would soon be the usual speed
  assert.match(judge([], run(29.9)).warnings.join(), /below 30/);
  assert.deepEqual(judge([], run(30)).warnings, []);
  // Below the floor the run still counts, so that a further drop is seen.
  assert.equal(judge([], run(24)).ok, 1);
  assert.equal(judge([run(24)], run(20)).ok, 0);
  // Another device, quality, screen size or length of flight is not compared.
  for (const other of [{ device: 'other' }, { frames: 20 }, { screen: '730x360@2' }])
    assert.deepEqual(judge(history, run(31, other)).warnings, []);
});

test('weeks follow the calendar over the new year', () => {
  assert.equal(week('2026-12-28'), '2026-W53');
  assert.equal(week('2027-01-03'), '2026-W53');
  assert.equal(week('2027-01-04'), '2027-W01');
  const table = weekly([run(50), run(40), run(48, { date: '2027-01-04T10:00:00Z' })]);
  assert.equal(table, '2026-W53  A5 low  45.0 fps, 2 runs\n2027-W01  A5 low  48.0 fps (+3.0), 1 runs');
});
