// Connects the play rules of @uz3d/core to the game server: the streets from the city files, the saved state of a
// player, joins, messages, ticks.
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FOOD_PLACES } from '@uz3d/core/rules/food-places';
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
import { TRACKS } from '@uz3d/core/rules/tracks';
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
    /** The traffic's: fewer cars round one player for a while. Absent where there is no traffic. */
    calm: { around(id: number, radius: number, ms: number, way?: string[]): void };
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
/** Whether the race feature has been given its tracks, and which. */
let wired = false;
let tracks: typeof TRACKS = [];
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

/**
 * A wide quiet side street 1.1 km from the Chorsu dome, straight for half a kilometre with no big road and no traffic
 * light: the newcomer's ride is found straight on and nothing on it makes them wait.
 */
const FIRST_SPOT = { x: -3065, z: -838, yaw: 1.479 };
/** Where a newcomer is put, once the streets are read; none on the prototype. */
let firstSpot: [number, number, number, number] | undefined;
let network: ReturnType<typeof roadGraph> | undefined;

/** The point of the streets nearest `near`, in the right-hand lane of the way that agrees with its yaw. */
export function spotOn(
  roads: { drive: boolean; lanes: [number, number]; line: ArrayLike<number>; y?: ArrayLike<number>; width?: number }[],
  near: typeof FIRST_SPOT,
): [number, number, number, number] | undefined {
  let best = 30;
  let spot: [number, number, number, number] | undefined;
  for (const { drive, lanes, line, y, width = 0 } of roads) {
    if (!drive) continue;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i], line[i + 1], line[i + 2] - line[i], line[i + 3] - line[i + 1]];
      const t = Math.max(0, Math.min(1, ((near.x - ax) * dx + (near.z - az) * dz) / (dx * dx + dz * dz || 1)));
      const [x, z] = [ax + dx * t, az + dz * t];
      const off = Math.hypot(x - near.x, z - near.z);
      if (off >= best) continue;
      const forward = Math.cos(Math.atan2(dx, dz) - near.yaw) >= 0;
      if (!lanes[forward ? 0 : 1]) continue;
      best = off;
      const yaw = Math.atan2(dx, dz) + (forward ? 0 : Math.PI);
      const aside = lanes[0] && lanes[1] ? width / 4 : 0;
      const low = y?.[i / 2] ?? 0;
      // Set down from a little above, as at the city's own starting places.
      const height = low + ((y?.[i / 2 + 1] ?? low) - low) * t + 0.7;
      spot = [x - Math.cos(yaw) * aside, height, z + Math.sin(yaw) * aside, yaw];
    }
  }
  return spot;
}

/** Where the city's traffic lights stand: the ends of the roads at the nodes that have them. */
export function lightsOf(
  roads: { a: string; b: string; line: ArrayLike<number> }[],
  signals: string[],
): [number, number][] {
  const lit = new Set(signals);
  const at = new Map<string, [number, number]>();
  for (const { a, b, line } of roads) {
    if (lit.has(a)) at.set(a, [line[0], line[1]]);
    if (lit.has(b)) at.set(b, [line[line.length - 2], line[line.length - 1]]);
  }
  return [...at.values()];
}

/**
 * The ids of the roads a way runs along, in the order it meets them: every 8 m of it, the road it lies on. A road it
 * only crosses is not one of them.
 */
export function roadsOn(roads: { id: string; line: ArrayLike<number> }[], way: number[]): string[] {
  const xs = way.filter((_, i) => i % 2 === 0);
  const zs = way.filter((_, i) => i % 2 === 1);
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  // A long straight piece may run through without a corner inside.
  const near = roads.filter(({ line }) => {
    for (let i = 0; i + 3 < line.length; i += 2)
      if (
        Math.max(line[i], line[i + 2]) > west - 4 &&
        Math.min(line[i], line[i + 2]) < east + 4 &&
        Math.max(line[i + 1], line[i + 3]) > north - 4 &&
        Math.min(line[i + 1], line[i + 3]) < south + 4
      )
        return true;
    return false;
  });
  const found = new Set<string>();
  for (let i = 0; i + 3 < way.length; i += 2) {
    const [dx, dz] = [way[i + 2] - way[i], way[i + 3] - way[i + 1]];
    const length = Math.hypot(dx, dz);
    for (let s = 4; s < length; s += 8) {
      const [px, pz] = [way[i] + (dx * s) / length, way[i + 1] + (dz * s) / length];
      let best = 4;
      let on: string | undefined;
      for (const { id, line } of near) {
        for (let k = 0; k + 3 < line.length; k += 2) {
          const [ax, az, ex, ez] = [line[k], line[k + 1], line[k + 2] - line[k], line[k + 3] - line[k + 1]];
          const t = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez || 1)));
          const off = Math.hypot(ax + ex * t - px, az + ez * t - pz);
          // Alongside, not across.
          if (off < best && Math.abs(dx * ex + dz * ez) > 0.9 * length * Math.hypot(ex, ez)) [best, on] = [off, id];
        }
      }
      if (on) found.add(on);
    }
  }
  return [...found];
}

/** Nothing has been earned or done yet. */
export const isNew = (saved: Saved | undefined) => !saved?.progress?.xp && !saved?.done?.length;

/** Somebody whose state cannot be read is not seated: taken for a newcomer, they would start with an empty wallet. */
async function seat(p: Player) {
  if (!rules) return;
  const saved = await saves?.load(p.account);
  const { id } = p.body;
  if (waiting.get(id) !== p) return; // has left meanwhile, or an earlier try has seated them
  if (!rules.join(id, p.account, p.body, joining(p, saved))) return;
  waiting.delete(id);
  rules.command(id, { type: 'me' }, server.now());
  // A newcomer's first ride is not to stand in a queue.
  const way = rules.welcome(id, server.now());
  if (way) server.find('calm')?.around(id, 150, 120_000, network && roadsOn(network.roads, way));
}

const report = (e: unknown) => console.error('play: the database did not answer,', (e as Error).message);

const play: GameFeature = {
  name: 'play',
  after: ['save'],
  async start(ctx) {
    server = ctx;
    watching = false;
    wired = false;
    saves = ctx.find('saves');
    const read = (...file: string[]) => readFileSync(path.join(assetsDir() as string, ...file), 'utf8');
    // Jobs must lie on what the client shows: the small prototype, unless the server is started for the whole city.
    const whole = (process.env.GAME_CITY ?? 'prototype') !== 'prototype';
    // The prototype's file is read only when it is what is shown: a server of the whole city needs none.
    const city = whole ? '' : read('city', 'prototype', 'scene.json');
    network = whole
      ? roadGraph(process.env.GAME_ROADS || path.join(assetsDir() as string, 'build/city/roads.json'))
      : undefined;
    const graph = network?.roads;
    firstSpot = graph && spotOn(graph, FIRST_SPOT);
    // The tracks are streets of the whole city: there are none to race on in the prototype.
    tracks = graph ? TRACKS : [];
    const streets = streetsOf(
      graph ? cityRoads(graph) : prototypeRoads(city),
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
        lights: network && lightsOf(network.roads, network.signals),
        // The kitchens are of the whole city: the prototype's few streets have none.
        food: whole ? FOOD_PLACES : undefined,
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
  // After `save`, so a newcomer's place wins over wherever they last drove about without working.
  async spawn(who) {
    return firstSpot && isNew(await saves?.load(who.account)) ? firstSpot : undefined;
  },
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
      // What the street forbids is what a race is.
      violations?.on((v, p) => {
        if (!server.find('race')?.racing(p.account)) rules?.fine(p.body.id, v, server.now());
      });
    }
    if (!wired && tracks.length) {
      const race = server.find('race');
      wired = !!race;
      race?.add(tracks);
      race?.onFinish((f) => rules?.finished(f, server.now()));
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
