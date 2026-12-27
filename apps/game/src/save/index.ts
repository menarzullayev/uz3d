// What a player has survives the server. This folder keeps the place where everybody stood by itself; money,
// experience, jobs, places and property are kept when the rules use the `saves` service (`after: ['save']`).
import { readdirSync, statSync } from 'node:fs';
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
  // somebody on foot comes back in the car, so it is the car's place that counts
  const placeOf = (p: Player): Place => {
    const { x, y, z, yaw } = p.body.car ?? p.body;
    return [x, y, z, yaw];
  };
  const keep = (p: Player) => {
    const place = placeOf(p);
    if (inside.get(p) === place.join()) return;
    inside.set(p, place.join());
    saves?.keep(p.account, place);
  };
  return {
    name: 'save',
    async start(ctx) {
      if (!o.url) return console.warn('DATABASE_URL is not set: nothing is saved');
      const file = o.file ?? path.join(import.meta.dirname, '../../data/journal.jsonl');
      saves = await openSaves(o.url, file);
      for (const name of readdirSync(path.dirname(file))) {
        const other = path.join(path.dirname(file), name);
        if (/^journal-\d+\.jsonl$/.test(name) && other !== file && statSync(other).size)
          console.warn(`${other} holds unsaved changes: start a server once with that GAME_PORT`);
      }
      ctx.provide('saves', saves);
    },
    spawn: async (who) => saves?.place(who.account),
    join(p) {
      // standing where one appeared is not written: had the lookup failed, it would overwrite the real place
      inside.set(p, placeOf(p).join());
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
