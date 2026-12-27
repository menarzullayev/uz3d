// Connects the play rules of @uz3d/core to the game server: the streets from the city files, the saved state of a
// player, joins, messages, ticks.
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  type Building,
  cityRoads,
  createPlay,
  FREE_PAINTS,
  footprint,
  type Offence,
  type Road,
  type Saved,
  streetsOf,
} from '@uz3d/core/rules/index';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';
import type { GameCtx, GameFeature, Player } from '../feature.ts';
import { roadGraph } from '../roadgraph.ts';
import type { Saves } from '../save/saves.ts';
import { cityBuildings } from './buildings.ts';

declare module '../feature.ts' {
  interface GameServices {
    /** Offences the traffic sees (CAR-12). */
    violations: { on(f: (v: Offence, p: Player) => void): void };
    /** By account: whether either of the two has blocked the other (the moderation feature). */
    moderation: { blocked(a: string, b: string): boolean; cut(a: string, b: string): boolean };
  }
}

/** Drivable streets of the prototype city file: [width, 0 = for cars, points], everything in decimetres. */
export function prototypeRoads(json: string): Road[] {
  const { roads } = JSON.parse(json) as { roads: [number, boolean, number[]][] };
  return roads
    .filter(([width, onFoot]) => !onFoot && width >= 50)
    .map(([width, , points]) => ({ line: points.map((v) => v / 10), ...(width >= 70 && { wide: true }) }));
}

/**
 * Buildings of the prototype city file: [height, rings], in decimetres, the first ring is the outline. The file has no
 * ids, so a building is named by the middle of its outline, which a rebuild from the same data keeps.
 */
export function prototypeBuildings(json: string): Building[] {
  const { buildings } = JSON.parse(json) as { buildings: [number, number[][]][] };
  const seen = new Set<string>();
  return buildings.flatMap(([height, [ring]]) => {
    const outline = ring.map((v) => v / 10);
    const at = footprint(outline);
    const id = `p:${Math.round(at.x * 10)}:${Math.round(at.z * 10)}`;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, outline, height: height / 10 }];
  });
}

let server: GameCtx;
/** Nothing until the database has said who owns what: rules made without that would sell owned buildings again. */
let rules: ReturnType<typeof createPlay> | undefined;
let open: () => Promise<void>;
/** Nothing without a database: then nothing is kept and everybody is a newcomer. */
/** `keepsOpenings`: it writes game.loot_opening, so boxes may be sold to accounts. */
let saves: (Saves & { keepsOpenings?: boolean }) | undefined;
/** By body id: players not seated yet, because their saved state could not be read or their old seat is still taken. */
const waiting = new Map<number, Player>();
let tried = 0;
/** Whether the traffic's offences are listened to already. */
let watching = false;
/** Players a message did not reach (a slow reader): a little later they are told everything again. */
const behind = new Set<number>();

/**
 * How the rules take a player. Only what was loaded is kept: a guest without a ticket has no account. A guest with a
 * ticket has one, and is a visitor all the same.
 */
export const joining = (p: Pick<Player, 'guest' | 'adult' | 'undeclared'>, saved: Saved | undefined) => ({
  ...saved,
  guest: !saved,
  visitor: p.guest,
  adult: p.adult,
  // The account service says it on the ticket (SRV-32).
  undeclared: p.undeclared,
});

/** Somebody whose state cannot be read is not seated: taken for a newcomer, they would start with an empty wallet. */
async function seat(p: Player) {
  if (!rules) return;
  const saved = await saves?.load(p.account);
  const { id } = p.body;
  if (waiting.get(id) !== p) return; // has left meanwhile, or an earlier try has seated them
  if (!rules.join(id, p.account, p.body, joining(p, saved))) return;
  waiting.delete(id);
  rules.command(id, { type: 'me' }, server.now());
}

const report = (e: unknown) => console.error('play: the database did not answer,', (e as Error).message);

const play: GameFeature = {
  name: 'play',
  after: ['save'],
  async start(ctx) {
    server = ctx;
    watching = false;
    saves = ctx.find('saves');
    const read = (...file: string[]) => readFileSync(path.join(assetsDir() as string, ...file), 'utf8');
    // Jobs must lie on what the client shows: the small prototype, unless the server is started for the whole city.
    const whole = (process.env.GAME_CITY ?? 'prototype') !== 'prototype';
    // The prototype's file is read only when it is what is shown: a server of the whole city needs none.
    const city = whole ? '' : read('city', 'prototype', 'scene.json');
    const streets = streetsOf(
      whole
        ? cityRoads(
            roadGraph(process.env.GAME_ROADS || path.join(assetsDir() as string, 'build/city/roads.json')).roads,
          )
        : prototypeRoads(city),
      // Some seconds at the start, so that a way costs a millisecond afterwards and fits in a tick.
      true,
    );
    const tiled = whole ? cityBuildings(assetsDir() as string) : undefined;
    const buildings = tiled ?? prototypeBuildings(city);
    open = async () => {
      const deeds = await saves?.deeds();
      // Not waited for: it reads the whole city, and only where owned buildings are shown depends on it.
      tiled
        ?.find((deeds ?? []).map((d) => d.building))
        .catch((e) => console.error('play: the city could not be read,', e));
      rules ??= createPlay({
        store: saves?.store,
        // Asked each time: the moderation feature provides it, and says yes too while it cannot tell.
        blocked: (a, b) => ctx.find('moderation')?.blocked(a, b) ?? false,
        cut: (a, b) => ctx.find('moderation')?.cut(a, b) ?? false,
        // A deed is saved with its business and renovations, so accounts may have both.
        keepsBusiness: true,
        keepsRenovation: true,
        // Colours and boxes are sold to accounts only when every opening is written down.
        keepsItems: !!saves?.keepsOpenings,
        deeds,
        streets,
        buildings,
        send: (id, events) => {
          if (!ctx.say(id, { type: 'play', events })) behind.add(id);
        },
        // A box's content is drawn with this: not a generator that can be guessed.
        random: () => randomInt(2 ** 32) / 2 ** 32,
        newId: randomUUID,
      });
    };
    // A database that is not up yet must not leave the city without the game until the next restart.
    await open().catch(report);
  },
  // Free colours first: there are no rules yet while the database is down.
  mayPaint: (p, paint) => FREE_PAINTS.includes(paint) || !!rules?.mayPaint(p.body.id, paint),
  join(p) {
    waiting.set(p.body.id, p);
    return seat(p);
  },
  leave({ body }) {
    waiting.delete(body.id);
    rules?.leave(body.id);
    behind.delete(body.id); // after leave, whose last words reach nobody
  },
  message({ body }, m) {
    if (m.type !== 'play') return false;
    rules?.command(body.id, m.cmd, server.now());
    return true;
  },
  tick() {
    const now = server.now();
    rules?.tick(now);
    // Looked up here: the traffic may start after this feature, and the game goes on without it.
    if (!watching) {
      const violations = server.find('violations');
      // Marked first: a service that throws here must not stop every later tick at this line.
      watching = !!violations;
      violations?.on((v, p) => rules?.fine(p.body.id, v, server.now()));
    }
    if (now - tried < 5000) return;
    tried = now;
    if (!rules) return void open().catch(report);
    for (const p of waiting.values()) seat(p).catch(report);
    // Whoever still reads too slowly is put back by `send`.
    const late = [...behind];
    behind.clear();
    for (const id of late) rules.command(id, { type: 'me' }, now);
  },
};
export default play;
