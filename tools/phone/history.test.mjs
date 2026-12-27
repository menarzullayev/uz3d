import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { append, cooled, judge, paired, read, week, weekly } from './history.mjs';

const run = (fps, extra = {}) => ({
  date: '2026-12-28T10:00:00Z',
  commit: 'abc1234',
  device: 'A5',
  tier: 'low',
  screen: '360x730@2',
  frames: 240,
  fps,
  query: '',
  accepted: 0,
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
  assert.equal(b.query, '');
  // What comes back from the file is still the same kind of run.
  append(file, run(40, { device: 'Redmi, A5', query: 'ids=1,2' }));
  assert.equal(judge(read(file), run(31, { device: 'Redmi, A5', query: 'ids=1,2' })).slower, true);
  fs.rmSync(path.dirname(file), { recursive: true });
});

const five = (fps, extra) => Array.from({ length: 5 }, () => run(fps, extra));

test('slower than the floor or than usual is a warning', () => {
  const history = [run(48), run(50), run(52), run(99, { tier: 'high' }), run(99, { commit: 'abc1234+' })];
  assert.deepEqual(judge(history, run(46)), { warnings: [], slower: false });
  const drop = judge(history, run(44));
  assert.match(drop.warnings.join(), /12% slower than usual \(50/);
  assert.equal(drop.slower, true);
  assert.match(judge([], run(29.9)).warnings.join(), /below 30/);
  assert.deepEqual(judge([], run(30)).warnings, []);
  // Below the floor a further drop is still seen.
  assert.equal(judge([run(24)], run(20)).slower, true);
  // Another device, quality, screen size or length of flight is not compared.
  for (const other of [{ device: 'other' }, { frames: 20 }, { screen: '730x360@2' }, { query: 'drive' }])
    assert.deepEqual(judge(history, run(31, other)).warnings, []);
});

test('small losses add up, one lucky run does not count, an accepted speed starts over', () => {
  const slide = [...five(50), run(48), run(46.5), run(45.5)];
  assert.equal(judge(slide, run(44)).slower, true);
  assert.equal(judge([...five(50), run(70)], run(46)).slower, false);
  const accepted = [...five(50), run(40, { accepted: 1 })];
  assert.equal(judge(accepted, run(39)).slower, false);
  assert.equal(judge(accepted, run(35)).slower, true);
});

test('weeks follow the calendar over the new year', () => {
  assert.equal(week('2026-12-28'), '2026-W53');
  assert.equal(week('2027-01-03'), '2026-W53');
  assert.equal(week('2027-01-04'), '2027-W01');
  const table = weekly([run(50), run(40), run(48, { date: '2027-01-04T10:00:00Z' })]);
  assert.equal(
    table,
    '2026-W53  A5 low 360x730@2 n=240  45.0 fps, 2 runs\n2027-W01  A5 low 360x730@2 n=240  48.0 fps (+3.0), 1 runs',
  );
});

test('a hot phone is waited for, and measured with a warning when it stays hot', async () => {
  const phone = async (temperatures, limit) => {
    const said = [];
    let slept = 0;
    const read = () => temperatures[Math.min(slept, temperatures.length - 1)];
    const sleep = async () => slept++;
    const at = await cooled(read, sleep, (line) => said.push(line), { limit, step: 1000 });
    return { at, slept, said: said.join('\n') };
  };
  assert.deepEqual(await phone([34.9], 5000), { at: 34.9, slept: 0, said: '' });
  const cools = await phone([39, 36, 35], 5000);
  assert.deepEqual([cools.at, cools.slept], [35, 2]);
  assert.doesNotMatch(cools.said, /WARNING/);
  const stays = await phone([39], 3000);
  assert.deepEqual([stays.at, stays.slept], [39, 3]);
  assert.match(stays.said, /WARNING: still 39 °C/);
});

test('old and new are measured in turn, and a difference inside the spread is said to be one', () => {
  const measure = (frames, times = []) => {
    const order = [];
    const text = paired((side) => {
      order.push(side);
      const fps = frames.shift();
      return { fps, p95ms: times.shift() ?? 20 };
    });
    return { order: order.join(), text };
  };
  const clear = measure([50, 60, 51, 61]);
  assert.equal(clear.order, 'old,new,old,new');
  assert.match(clear.text, /^fps: old 50 and 51, new 60 and 61: \+19\.8%, better$/m);
  // milliseconds that rose are worse, though the sign is a plus
  assert.match(measure([50, 40, 50, 40], [20, 25, 20, 25]).text, /ms: old 20 and 20, new 25 and 25: \+25\.0%, worse$/m);
  assert.match(measure([50, 51, 56, 57]).text, /^fps: .*within the spread of the runs\)$/m);
});
