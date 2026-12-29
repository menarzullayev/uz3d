import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PASSENGER_CODES, RIDE_CODES } from '@uz3d/core/rules/taxi';
import en from '../../../../packages/i18n/src/messages/en.ts';
import ru from '../../../../packages/i18n/src/messages/ru.ts';
import uz from '../../../../packages/i18n/src/messages/uz.ts';
import { createPassenger, type Moment } from '../../src/play/remarks.ts';

test('a passenger greets, complains no more often than every 12 s, and thanks or grumbles once', () => {
  const say = createPassenger();
  const job = { who: 'timid', state: 'picked_up', jolts: 0, rushed: 0 };
  assert.equal(say(job, 1000, 0), 'greet');
  assert.equal(say({ ...job, jolts: 1 }, 900, 6000), 'harsh');
  assert.equal(say({ ...job, jolts: 2 }, 800, 7000), undefined);
  assert.equal(say({ ...job, jolts: 2, rushed: 1 }, 700, 20_000), 'fast');
  assert.equal(say(job, 490, 40_000), 'half');
  assert.equal(say(job, 150, 41_000), 'near');
  assert.equal(say({ ...job, state: 'done', rating: 3 }, 0, 50_000), 'sad');
  assert.equal(say({ ...job, state: 'done', rating: 3 }, 0, 51_000), undefined);
  assert.equal(say({ state: 'picked_up' }, 100, 60_000), undefined, 'a parcel says nothing');
});

test('every passenger has every line and every ride a name, in three languages', () => {
  const moments: Moment[] = ['greet', 'harsh', 'fast', 'half', 'near', 'happy', 'sad'];
  const keys = [
    ...PASSENGER_CODES.flatMap((who) => moments.map((m) => `play.pax.${who}.${m}`)),
    ...RIDE_CODES.map((r) => `play.ride.${r}`),
  ];
  for (const texts of [uz, ru, en] as Record<string, string>[]) for (const key of keys) assert.ok(texts[key], key);
});
