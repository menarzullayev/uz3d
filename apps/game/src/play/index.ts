// Connects the play rules of @uz3d/core to the game server: the streets from the city files, the saved state of a
// player, joins, messages, ticks.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type Building, cityRoads, createPlay, footprint, type Road, streetsOf } from '@uz3d/core/rules/index';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';
import type { GameCtx, GameFeature, Player } from '../feature.ts';
import type { Saves } from '../save/saves.ts';

/** Drivable streets of the prototype city file: [width, 0 = for cars, points], everything in decimetres. */
export function prototypeRoads(json: string): Road[] {
  const { roads } = JSON.parse(json) as { roads: [number, boolean, number[]][] };
  return roads
    .filter(([width, onFoot]) => !onFoot && width >= 50)
    .map(([, , points]) => ({ line: points.map((v) => v / 10) }));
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
let rules: ReturnType<typeof createPlay>;
/** Nothing without a database: then nothing is kept and everybody is a newcomer. */
let saves: Saves | undefined;
/** By body id: players not seated yet, because their saved state could not be read or their old seat is still taken. */
const waiting = new Map<number, Player>();
let tried = 0;

/** Somebody whose state cannot be read is not seated: taken for a newcomer, they would start with an empty wallet. */
async function seat(p: Player) {
  const saved = await saves?.load(p.account);
  const { id } = p.body;
  if (waiting.get(id) !== p) return; // has left meanwhile, or an earlier try has seated them
  // Only what was loaded is kept: a guest without a ticket has no account.
  if (!rules.join(id, p.account, p.body, { ...saved, guest: !saved })) return;
  waiting.delete(id);
  rules.command(id, { type: 'me' }, server.now());
}

const play: GameFeature = {
  name: 'play',
  after: ['save'],
  async start(ctx) {
    server = ctx;
    saves = ctx.find('saves');
    const read = (...file: string[]) => readFileSync(path.join(assetsDir() as string, ...file), 'utf8');
    // Jobs must lie on what the client shows: the small prototype, unless the server is started for the whole city.
    const whole = (process.env.GAME_CITY ?? 'prototype') !== 'prototype';
    // shortcut: buildings are still the prototype's; take them from the logic tiles when the whole city is shown.
    const city = read('city', 'prototype', 'scene.json');
    rules = createPlay({
      store: saves?.store,
      deeds: await saves?.deeds(),
      streets: streetsOf(whole ? cityRoads(read('build', 'city', 'roads.json')) : prototypeRoads(city)),
      buildings: prototypeBuildings(city),
      send: (id, events) => ctx.say(id, { type: 'play', events }),
      random: Math.random,
      newId: randomUUID,
    });
  },
  join(p) {
    waiting.set(p.body.id, p);
    return seat(p);
  },
  leave({ body }) {
    waiting.delete(body.id);
    rules.leave(body.id);
  },
  message({ body }, m) {
    if (m.type !== 'play') return false;
    rules.command(body.id, m.cmd, server.now());
    return true;
  },
  tick() {
    const now = server.now();
    rules.tick(now);
    if (!waiting.size || now - tried < 5000) return;
    tried = now;
    for (const p of waiting.values()) seat(p).catch((e) => console.error('play: not seated', (e as Error).message));
  },
};
export default play;
