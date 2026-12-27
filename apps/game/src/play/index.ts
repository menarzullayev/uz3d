// Connects the play rules of @uz3d/core to the game server: the streets from the city files, joins, messages, ticks.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type Building, createPlay, footprint, type Road, streetsOf } from '@uz3d/core/rules/index';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';
import type { GameCtx, GameFeature } from '../feature.ts';

/** Drivable streets of the prototype city file: [width, 0 = for cars, points], everything in decimetres. */
export function prototypeRoads(json: string): Road[] {
  const { roads } = JSON.parse(json) as { roads: [number, boolean, number[]][] };
  return roads
    .filter(([width, onFoot]) => !onFoot && width >= 50)
    .map(([, , points]) => ({ line: points.map((v) => v / 10) }));
}

/** Junctions are only at the ends of a road, so the points between, laid every few metres, may be thinned. */
function thinned(line: number[]): number[] {
  const out = [line[0], line[1]];
  for (let i = 2; i < line.length - 2; i += 2) {
    if (Math.hypot(line[i] - out[out.length - 2], line[i + 1] - out[out.length - 1]) >= 30)
      out.push(line[i], line[i + 1]);
  }
  out.push(line[line.length - 2], line[line.length - 1]);
  return out;
}

/**
 * The drivable streets of the whole city, `<assets>/build/city/roads.json` from the map team: lines in metres with
 * lanes along and against them.
 */
export function cityRoads(json: string): Road[] {
  const { roads } = JSON.parse(json) as { roads: { drive: boolean; lanes: [number, number]; line: number[] }[] };
  return roads.flatMap(({ drive, lanes: [along, against], line: full }) => {
    if (!drive) return [];
    const line = thinned(full);
    if (along && against) return [{ line }];
    // Driven only against the way it is drawn: turned round.
    const turned = () => Array.from({ length: line.length }, (_, i) => line[line.length - 2 - i + 2 * (i % 2)]);
    return [{ line: along ? line : turned(), oneWay: true }];
  });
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

const play: GameFeature = {
  name: 'play',
  start(ctx) {
    server = ctx;
    const read = (...file: string[]) => readFileSync(path.join(assetsDir() as string, ...file), 'utf8');
    // Jobs must lie on what the client shows: the small prototype, unless the server is started for the whole city.
    const whole = (process.env.GAME_CITY ?? 'prototype') !== 'prototype';
    // shortcut: buildings are still the prototype's; take them from the logic tiles when the whole city is shown.
    const city = read('city', 'prototype', 'scene.json');
    // shortcut: nothing is stored yet, money lasts as long as the connection; give `store` once db has accounts.
    rules = createPlay({
      streets: streetsOf(whole ? cityRoads(read('build', 'city', 'roads.json')) : prototypeRoads(city)),
      buildings: prototypeBuildings(city),
      send: (id, events) => ctx.say(id, { type: 'play', events }),
      random: Math.random,
      newId: randomUUID,
    });
  },
  join({ account, body, guest }) {
    if (rules.join(body.id, account, body, { guest })) rules.command(body.id, { type: 'me' }, server.now());
  },
  leave({ body }) {
    rules.leave(body.id);
  },
  message({ body }, m) {
    if (m.type !== 'play') return false;
    rules.command(body.id, m.cmd, server.now());
    return true;
  },
  tick() {
    rules.tick(server.now());
  },
};
export default play;
