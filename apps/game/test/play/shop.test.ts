// The shop as the server runs it: open to accounts once the store keeps the openings, and a car's colour is checked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProgress } from '@uz3d/core/rules/level';
import { FREE_PAINTS, PAINTS } from '@uz3d/core/rules/shop';
import play from '../../src/play/index.ts';
import { stand } from './stand.ts';

test('a car is painted only in a free colour or one of its own', async () => {
  const stored: { item?: string; opening?: { roll: number } }[] = [];
  const saves = {
    keepsOpenings: true,
    load: async () => ({ balance: 1_000_000, progress: newProgress(), album: { found: [], photos: [] } }),
    deeds: async () => [],
    store: (c: (typeof stored)[number]) => stored.push(c),
  };
  const s = stand({ saves });
  const [owner, other] = [s.player(1), s.player(2)];
  const may = (p: typeof owner, paint: number) => play.mayPaint!(p, paint);
  // Before the database has answered there are no rules yet: the free colours are everybody's all the same.
  assert.equal(may(owner, FREE_PAINTS[0]), true);
  assert.equal(may(owner, PAINTS.anor.color), false);
  await s.start();
  await play.join!(owner);
  await play.join!(other);
  assert.equal(may(owner, PAINTS.anor.color), false);
  s.send(owner, { type: 'shop', do: 'buy', code: 'anor' });
  assert.equal(stored.at(-1)!.item, 'anor');
  assert.equal(may(owner, PAINTS.anor.color), true);
  assert.equal(may(other, PAINTS.anor.color), false);

  s.send(owner, { type: 'shop', do: 'box' });
  const { roll } = stored.at(-1)!.opening!;
  assert.ok(roll >= 0 && roll < 1);
  assert.equal(s.last(owner, 'shop')!.box.history?.[0].roll, roll);

  // Each box is drawn anew: the same number twice from a fair source is one chance in a hundred thousand million.
  s.pass(1000);
  s.send(owner, { type: 'shop', do: 'box' });
  assert.equal(stored.filter((c) => c.opening).length, 2);
  assert.notEqual(stored.at(-1)!.opening!.roll, roll);

  // The age the ticket says is the age the rules go by.
  const minor = { ...s.player(3), adult: false };
  await play.join!(minor);
  s.send(minor, { type: 'shop', do: 'box' });
  assert.equal(s.last(minor, 'refused')!.code, 'box-age');
});
