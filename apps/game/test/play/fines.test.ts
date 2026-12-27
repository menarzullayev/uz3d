// Offences the traffic reports reach the fines, whenever the traffic starts; without it the game goes on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FINES, type Offence } from '@uz3d/core/rules/fines';
import { newProgress } from '@uz3d/core/rules/level';
import type { Player } from '../../src/feature.ts';
import play from '../../src/play/index.ts';
import { stand } from './stand.ts';

test('an offence of the traffic costs the driver money', async () => {
  let report: ((v: Offence, p: Player) => void) | undefined;
  let subscribed = 0;
  const services: Record<string, unknown> = {
    saves: {
      // Past the first hour, so fines are taken.
      load: async () => ({
        balance: 100_000,
        progress: { ...newProgress(), xp: FINES.newcomerXp },
        album: { found: [], photos: [] },
      }),
      deeds: async () => [],
      store: () => {},
    },
  };
  const s = stand(services);
  await s.start();
  const driver = s.player(1);
  await play.join!(driver);
  s.pass(100);
  services.violations = {
    on: (f: typeof report) => {
      subscribed++;
      report = f;
    },
  };
  s.pass(100);
  s.pass(100);
  assert.equal(subscribed, 1);
  report!({ kind: 'red-light' }, driver);
  assert.deepEqual(s.last(driver, 'fine'), { type: 'fine', kind: 'red-light', amount: FINES['red-light'] });
  const taken = s.last(driver, 'money')!;
  assert.deepEqual([taken.reason, taken.delta], ['fine', -FINES['red-light']]);
});
