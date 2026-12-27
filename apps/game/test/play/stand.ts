// The play feature as the server starts it, on a stand-in town. Each test file gives its own account services.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import type { GameCtx, Player } from '../../src/feature.ts';
import play from '../../src/play/index.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'uz3d-play-'));
mkdirSync(path.join(dir, 'city', 'prototype'), { recursive: true });
writeFileSync(
  path.join(dir, 'city', 'prototype', 'scene.json'),
  JSON.stringify({ roads: [[60, false, [0, 0, 2000, 0]]], buildings: [] }),
);
process.env.UZ3D_ASSETS = dir;
process.env.GAME_CITY = 'prototype';

export function stand(services: Record<string, unknown>) {
  let now = 1_800_000_000_000;
  const said = new Map<number, PlayEvent[]>();
  const ctx = {
    find: (name: string) => services[name],
    say: (id: number, m: { events: PlayEvent[] }) => {
      said.set(id, [...(said.get(id) ?? []), ...m.events]);
      return true;
    },
    now: () => now,
  } as unknown as GameCtx;
  return {
    start: () => play.start!(ctx),
    /** Player `id`, `id * 5` m along the street. */
    player: (id: number, guest = false) =>
      ({
        account: `account-${id}`,
        guest,
        adult: true,
        body: { id, x: id * 5, z: 0, speed: 0, yaw: 0, moved: now },
      }) as unknown as Player,
    send: (p: Player, cmd: PlayCommand) => play.message!(p, { type: 'play', cmd }),
    /** The latest event of a kind a player was told. */
    last: <T extends PlayEvent['type']>(p: Player, type: T) =>
      said.get(p.body.id)?.findLast((e) => e.type === type) as Extract<PlayEvent, { type: T }> | undefined,
    pass: (ms: number) => {
      now += ms;
      play.tick!(0);
    },
  };
}
