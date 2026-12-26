// Connects the play rules of @uz3d/core to this server: the streets from the city files, ids and randomness.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createPlay as createRules, type PlayOptions, type Road } from '@uz3d/core/rules/index';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';

/** Drivable streets of the prototype city file: [width, 0 = for cars, points], everything in decimetres. */
export function prototypeRoads(json: string): Road[] {
  const { roads } = JSON.parse(json) as { roads: [number, boolean, number[]][] };
  return roads
    .filter(([width, onFoot]) => !onFoot && width >= 50)
    .map(([, , points]) => ({ line: points.map((v) => v / 10) }));
}

/** shortcut: reads the prototype city; take TileLogic.roads once pipeline/city writes level 0 tiles. */
export const createPlay = (o: Pick<PlayOptions, 'send' | 'store'>) =>
  createRules({
    ...o,
    roads: prototypeRoads(readFileSync(path.join(assetsDir() as string, 'city', 'prototype', 'scene.json'), 'utf8')),
    random: Math.random,
    newId: randomUUID,
  });
