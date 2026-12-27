// The play feature as the server runs it: friendships go by what the account and moderation services say.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProgress } from '@uz3d/core/rules/level';
import type { Player } from '../../src/feature.ts';
import play from '../../src/play/index.ts';
import { stand } from './stand.ts';

test('a block hides at once, and a guest with a ticket makes no friendship that is stored', async () => {
  let blocked = false;
  const stored: string[] = [];
  const saves = {
    load: async () => ({
      balance: 1_000_000,
      progress: newProgress(),
      album: { found: [], photos: [] },
      friends: [],
    }),
    deeds: async () => [],
    store: (c: { friend?: string }) => c.friend && stored.push(c.friend),
  };
  const s = stand({ saves, moderation: { blocked: () => blocked, cut: () => false } });
  await s.start();
  const players = [s.player(1), s.player(2), s.player(3, true)];
  for (const p of players) await play.join!(p);
  const ask = (p: Player) => s.send(p, { type: 'social', do: 'friend' });
  const places = (p: Player) => s.last(p, 'friends')!.list.map((f) => f.id);

  // The guest first, standing beside 2: then they are friends and nothing of it is stored.
  ask(players[2]);
  ask(players[1]);
  assert.deepEqual(places(players[1]), [3]);
  assert.deepEqual(stored, []);
  ask(players[0]);
  ask(players[1]);
  assert.deepEqual(places(players[0]), [2]);
  assert.equal(stored.length, 1);

  blocked = true;
  s.pass(2000);
  assert.deepEqual(places(players[0]), []);

  // This store does not keep what a box was drawn with, so accounts are not sold to yet.
  s.send(players[0], { type: 'shop', do: 'buy', code: 'anor' });
  assert.equal(s.last(players[0], 'refused')!.code, 'shop-not-yet');
  for (const p of players) play.leave!(p);

  // Somebody who has not said their age (the ticket says so) hears nothing, and the one asking is answered as ever.
  blocked = false;
  const [asker, unsaid] = [s.player(5), { ...s.player(6), undeclared: true }];
  for (const p of [asker, unsaid]) await play.join!(p);
  ask(asker);
  assert.equal(s.last(asker, 'friend')!.state, 'asked');
  assert.equal(s.last(unsaid, 'friend'), undefined);
  for (const p of [asker, unsaid]) play.leave!(p);
});
