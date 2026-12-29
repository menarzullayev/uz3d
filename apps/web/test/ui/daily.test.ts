import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAILY_CODES } from '@uz3d/core/rules/daily';
import { LANGS, translate } from '@uz3d/i18n';
import { dailyText } from '../../src/ui/daily.ts';

const task = (code: 'ride' | 'bus' | 'mahalla-jobs', done: number, of: number, paid = false, mine?: number) => ({
  code,
  done,
  of,
  paid,
  mine,
});
const day = (paid: boolean, n = 5) => ({
  type: 'daily' as const,
  day: n,
  tasks: [task('ride', paid ? 1 : 0, 1, paid), task('bus', 0, 1), task('mahalla-jobs', 9, 25, false, 2)],
});

test('three rows: the task, how far it is, the own part of the shared one, the pay or that it was paid', () => {
  const { title, rows, said } = dailyText('en', day(true));
  assert.match(title, /1\/3/);
  assert.equal(rows.length, 3);
  assert.match(rows[0]!, /✓/);
  assert.match(rows[1]!, /0\/1 · \+10.?000/);
  assert.match(rows[2]!, /9\/25 .*2/);
  assert.equal(said, '');
});

test('a task paid while one watches is said once, not what was paid before or yesterday', () => {
  assert.match(dailyText('en', day(true), day(false)).said, /6.?000/);
  assert.equal(dailyText('en', day(true), day(true)).said, '');
  assert.equal(dailyText('en', day(true), day(false, 4)).said, '');
});

test('every task there is has its words in every language', () => {
  for (const lang of LANGS)
    for (const code of DAILY_CODES) assert.ok(!translate(lang, `daily.task.${code}`, { of: 3 }).startsWith('daily.'));
});
