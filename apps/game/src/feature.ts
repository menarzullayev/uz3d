/**
 * How the teams' server code meets. Every folder in apps/game/src with an index.ts default-exports one GameFeature;
 * it is found and started by itself, nobody has to add it to a list.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SlowFromClient, SlowFromServer } from '@uz3d/core';
import type { Body, World } from './world.ts';

export interface Player {
  body: Body;
  /** Who it is in the database. A guest gets a new one every time. */
  account: string;
}
export interface GameCtx {
  world: World;
  /** Unix time in ms. Rules take time from here, never from the clock. */
  now(): number;
  /** To one player, by body id. Silently nothing when the player has left. */
  say(id: number, m: SlowFromServer): void;
}
export interface GameFeature {
  name: string;
  /** Names of features that must start earlier. */
  after?: string[];
  start?(ctx: GameCtx): void | Promise<void>;
  join?(p: Player): void;
  leave?(p: Player): void;
  /** A validated slow message the server itself does not handle. Return true if it was yours. */
  message?(p: Player, m: SlowFromClient): boolean;
  /** 15 times a second. dt in seconds. */
  tick?(dt: number): void;
}

export async function findFeatures(dir = import.meta.dirname): Promise<GameFeature[]> {
  const out: GameFeature[] = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = path.join(dir, d.name, 'index.ts');
    if (!d.isDirectory() || !fs.existsSync(file)) continue;
    const feature = (await import(pathToFileURL(file).href)).default as GameFeature | undefined;
    if (!feature?.name) throw new Error(`${d.name}/index.ts must default-export a GameFeature`);
    out.push(feature);
  }
  return out;
}
