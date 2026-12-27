// What a player has survives the server. This folder keeps the place where everybody stood by itself; money,
// experience, jobs, places and property are kept when the rules use the `saves` service (`after: ['save']`).
import path from 'node:path';
import type { GameFeature, Player } from '../feature.ts';
import { openSaves, type Place, type Saves } from './saves.ts';

declare module '../feature.ts' {
  interface GameServices {
    /** Not there when there is no database: take it with `find`. */
    saves: Saves;
  }
}

export function saveFeature(o: { url?: string; file?: string; everySeconds?: number } = {}): GameFeature {
  let saves: Saves | undefined;
  /** Who is in, and the last place written, so that standing still costs nothing. */
  const inside = new Map<Player, string>();
  const every = o.everySeconds ?? 10;
  let since = 0;
  const keep = (p: Player) => {
    const { x, y, z, yaw } = p.body;
    const place: Place = [x, y, z, yaw];
    if (inside.get(p) === place.join()) return;
    inside.set(p, place.join());
    saves?.keep(p.account, place);
  };
  return {
    name: 'save',
    async start(ctx) {
      if (!o.url) return console.warn('DATABASE_URL is not set: nothing is saved');
      saves = await openSaves(o.url, o.file ?? path.join(import.meta.dirname, '../../data/journal.jsonl'));
      ctx.provide('saves', saves);
    },
    spawn: async (who) => saves?.place(who.account),
    join(p) {
      inside.set(p, '');
    },
    leave(p) {
      keep(p);
      inside.delete(p);
    },
    tick(dt) {
      since += dt;
      if (since < every) return;
      since = 0;
      for (const p of inside.keys()) keep(p);
    },
    stop: async () => saves?.close(),
  };
}

export default saveFeature({
  url: process.env.DATABASE_URL,
  // one file per server: two on one machine must not write into each other's
  file: path.join(
    process.env.GAME_SAVE_DIR ?? path.join(import.meta.dirname, '../../data'),
    `journal-${process.env.GAME_PORT ?? 4500}.jsonl`,
  ),
});
