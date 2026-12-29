// The day's tasks run where nothing is stored, or where the store keeps them; its totals are what they start from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tashkentDay } from '@uz3d/core/rules/level';
import play from '../../src/play/index.ts';
import { stand } from './stand.ts';

const store = (more: object) => ({ load: async () => undefined, deeds: async () => [], store: () => {}, ...more });

test('a store that keeps the tasks is asked for the day’s totals and the tasks are given out', async () => {
  let asked = 0;
  const s = stand({
    saves: store({
      keepsDaily: true,
      dailyTotals: async () => {
        asked++;
        return { day: tashkentDay(Date.now()), totals: {} };
      },
    }),
  });
  await s.start();
  const driver = s.player(1);
  await play.join!(driver);
  s.pass(100);
  assert.equal(asked, 1);
  assert.equal(s.last(driver, 'daily')!.tasks.length, 3);
});

test('a store that does not keep them gives none', async () => {
  const s = stand({ saves: store({}) });
  await s.start();
  const driver = s.player(1);
  await play.join!(driver);
  s.pass(100);
  assert.equal(s.last(driver, 'daily'), undefined);
});
