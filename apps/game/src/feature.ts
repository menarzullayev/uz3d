/**
 * How the teams' server code meets. Every folder in apps/game/src with an index.ts default-exports one GameFeature;
 * it is found and started by itself, nobody has to add it to a list.
 * A folder shares objects with others through `provide` / `use`, typed by declaration merging:
 *   declare module '../feature.ts' { interface GameServices { roads: RoadGraph } }
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PlaceName, Registry, SlowFromClient, SlowFromServer } from '@uz3d/core';
import type { Body, World } from './world.ts';

// biome-ignore lint/suspicious/noEmptyInterface: filled by declaration merging
export interface GameServices {}

/** Who somebody is, as told by the account service. */
export interface Identity {
  /** Key of the account in the database, or `guest:<random>`. */
  account: string;
  guest: boolean;
  /** Empty for a guest: the client writes its own word. */
  name: string;
  /** What others report or block this player by. */
  code?: string;
  /** Of a member: what those who are not told `code` report by. New on every visit, so nobody is known by it. */
  veil?: string;
  /** Said to be 18 or older. Boxes and the 18+ groups are closed for everybody else. */
  adult: boolean;
  /** Has not said how old they are: no chat, friendships or gifts until they have. */
  undeclared?: boolean;
  /** When the ticket was signed, Unix seconds: none without one. */
  issued?: number;
  /** Came by a friend's link: true for the friend's account. */
  near?(account: string): boolean;
}
export interface Player extends Identity {
  body: Body;
}
export interface GameCtx extends Registry<GameServices> {
  world: World;
  /** Unix time in ms. Rules take time from here, never from the clock. */
  now(): number;
  /** To one player, by body id. False when it was not sent: the player has left, or reads too slowly just now. */
  say(id: number, m: SlowFromServer): boolean;
  /** Sends the player away: an error with this code, then the line is closed. */
  kick(id: number, code: string): void;
}
/**
 * Every hook may be async. An exception or a rejection is printed and counted, it never stops the server.
 * For one player the order is always join (finished), then messages, then leave, once.
 * A join, leave or stop that takes more than five seconds is not waited for any longer, but it is not stopped either: it may
 * still finish while the next session of the same account has begun. Saving must stand that, for example by a version number.
 */
export interface GameFeature {
  name: string;
  /** Names of features that must start earlier. If one of them fails to start, this one is left out as well. */
  after?: string[];
  /** The server does not start without it: what keeps people out must not be left out quietly. */
  required?: boolean;
  start?(ctx: GameCtx): void | Promise<void>;
  /**
   * Where this one should appear, [x, y, z, yaw], asked before the welcome. Nothing: the city's start. `scene` is the
   * place their visit opened at, as their page says.
   */
  spawn?(who: Identity, scene?: PlaceName): Promise<[number, number, number, number] | undefined>;
  join?(p: Player): void | Promise<void>;
  leave?(p: Player): void | Promise<void>;
  /** A code saying why this one does not come in, asked before anything is done for them. */
  turnsAway?(who: Identity): string | undefined;
  /** A code saying why this player may not do this, asked before anybody handles the message. */
  refuses?(p: Player, m: SlowFromClient): string | undefined;
  /** A validated slow message the server itself does not handle. Return true, at once, if it is yours. */
  message?(p: Player, m: SlowFromClient): boolean;
  /** False keeps the chat of `from` from `to`. With `to` the speaker itself it asks whether they may speak at all. */
  hears?(to: Player, from: Player): boolean;
  /** Whether this player may drive in this colour. Anything but true refuses it. */
  mayPaint?(p: Player, paint: number): boolean;
  /** True: `to` is not told the name, number plate and code of `of`; the car itself is seen. Anything but false hides. */
  hides?(of: Player, to: Player): boolean;
  /** True: nothing is hidden between this player and another who is also true. Asked once a tick, so `hides` is not. */
  plain?(p: Player): boolean;
  /** 15 times a second, dt in seconds. Not awaited. */
  tick?(dt: number): void;
  /** The server is going down: save what must not be lost. Everybody has left before. */
  stop?(): void | Promise<void>;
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
