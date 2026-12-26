// Connects the play rules of @uz3d/core to the game server: the streets from the city files, joins, messages, ticks.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createPlay, type Road } from '@uz3d/core/rules/index';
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

let server: GameCtx;
let rules: ReturnType<typeof createPlay>;

const play: GameFeature = {
  name: 'play',
  start(ctx) {
    server = ctx;
    // shortcut: reads the prototype city; take TileLogic.roads once pipeline/city writes level 0 tiles.
    const city = readFileSync(path.join(assetsDir() as string, 'city', 'prototype', 'scene.json'), 'utf8');
    // shortcut: nothing is stored yet, money lasts as long as the connection; give `store` once db has accounts.
    rules = createPlay({
      roads: prototypeRoads(city),
      send: (id, events) => ctx.say(id, { type: 'play', events }),
      random: Math.random,
      newId: randomUUID,
    });
  },
  join({ account, body }) {
    if (rules.join(body.id, account, body)) rules.command(body.id, { type: 'me' }, server.now());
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
