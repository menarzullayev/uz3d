// The play feature as the server runs it: friendships go by what the account and moderation services say.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { newProgress } from '@uz3d/core/rules/level';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import type { GameCtx, Player } from '../../src/feature.ts';
import play from '../../src/play/index.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'uz3d-friends-'));
mkdirSync(path.join(dir, 'city', 'prototype'), { recursive: true });
writeFileSync(
  path.join(dir, 'city', 'prototype', 'scene.json'),
  JSON.stringify({ roads: [[60, false, [0, 0, 2000, 0]]], buildings: [] }),
);
process.env.UZ3D_ASSETS = dir;
process.env.GAME_CITY = 'prototype';

test('a block hides at once, and a guest with a ticket makes no friendship that is stored', async () => {
  let now = 1_800_000_000_000;
  let blocked = false;
  const stored: string[] = [];
  const said: PlayEvent[][] = [[], [], [], [], [], [], []];
  const saves = {
    load: async () => ({
      balance: 0,
      progress: newProgress(),
      album: { found: [], photos: [] },
      friends: [],
    }),
    deeds: async () => [],
    store: (c: { friend?: string }) => c.friend && stored.push(c.friend),
  };
  const ctx = {
    find: (name: string) => ({ saves, moderation: { blocked: () => blocked } })[name],
    say: (id: number, m: { events: PlayEvent[] }) => said[id].push(...m.events) > 0,
    now: () => now,
  } as unknown as GameCtx;
  await play.start!(ctx);
  const player = (id: number, guest: boolean) =>
    ({
      account: `account-${id}`,
      guest,
      adult: true,
      body: { id, x: id * 5, z: 0, speed: 0, yaw: 0, moved: now },
    }) as unknown as Player;
  const players = [player(1, false), player(2, false), player(3, true)];
  for (const p of players) await play.join!(p);
  const ask = (p: Player) =>
    play.message!(p, { type: 'play', cmd: { type: 'social', do: 'friend' } satisfies PlayCommand });
  const places = (id: number) =>
    (said[id].findLast((e) => e.type === 'friends') as Extract<PlayEvent, { type: 'friends' }>).list.map((f) => f.id);

  // The guest first, standing beside 2: then they are friends and nothing of it is stored.
  ask(players[2]);
  ask(players[1]);
  assert.deepEqual(places(2), [3]);
  assert.deepEqual(stored, []);
  ask(players[0]);
  ask(players[1]);
  assert.deepEqual(places(1), [2]);
  assert.equal(stored.length, 1);

  blocked = true;
  now += 2000;
  play.tick!(0);
  assert.deepEqual(places(1), []);
  for (const p of players) play.leave!(p);

  // Somebody who has not said their age (the ticket says so) is nobody to ask.
  blocked = false;
  const [asker, unsaid] = [player(5, false), { ...player(6, false), undeclared: true }];
  for (const p of [asker, unsaid]) await play.join!(p);
  ask(asker);
  assert.equal(said[5].findLast((e) => e.type === 'refused')?.code, 'nobody-near');
  assert.ok(said[6].every((e) => e.type !== 'friend'));
  for (const p of [asker, unsaid]) play.leave!(p);
});
