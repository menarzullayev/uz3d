// What the server runs on when it is not told, decided from the files that are there; and where somebody without a
// last place starts in the whole city.
import { existsSync } from 'node:fs';
import path from 'node:path';

export type Spawn = [x: number, y: number, z: number, yaw: number];

/**
 * Sets what is not set, before the features read it. An empty GAME_ROADS means no traffic.
 * Returns the road graph of the city if it has been built.
 */
export function cityDefaults(env: NodeJS.ProcessEnv, assets: string | undefined, say: (line: string) => void) {
  const file = assets && path.join(assets, 'build', 'city', 'roads.json');
  const roads = file && existsSync(file) ? file : undefined;
  env.GAME_ROADS ??= roads ?? '';
  env.GAME_CITY ??= roads && existsSync(path.join(assets as string, 'city', 'manifest.json')) ? 'whole' : 'prototype';
  env.GAME_TRAFFIC ??= '500';
  say(`city: ${env.GAME_CITY}`);
  say(`roads: ${env.GAME_ROADS || 'none'}`);
  say(`traffic: ${env.GAME_ROADS ? env.GAME_TRAFFIC : 0} cars`);
  return roads;
}

interface Street {
  drive: boolean;
  bridge: boolean;
  tunnel: boolean;
  kind: string;
  lanes: [number, number];
  width: number;
  line: ArrayLike<number>;
  y?: ArrayLike<number>;
}
/** Streets to start on: not motorways, not yards. */
const KINDS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
/** A shorter piece is a corner between two crossings, metres. */
const LONG = 30;
/** The car is put this far above the road line, as on the prototype: it settles by itself. */
const DROP = 0.7;

/** The middle of the street nearest the middle of the city: on the ground, in the right-hand lane, facing its way. */
export function streetSpawn(roads: Street[]): Spawn | undefined {
  let best = Number.POSITIVE_INFINITY;
  let spawn: Spawn | undefined;
  for (const r of roads) {
    if (!r.drive || r.bridge || r.tunnel || !KINDS.has(r.kind)) continue;
    const lengths: number[] = [];
    for (let i = 0; i + 3 < r.line.length; i += 2)
      lengths.push(Math.hypot(r.line[i + 2] - r.line[i], r.line[i + 3] - r.line[i + 1]));
    const long = lengths.reduce((a, b) => a + b, 0);
    if (long < LONG) continue;
    // the point half way along it, away from the crossings at its ends
    let k = 0;
    let left = long / 2;
    for (; k < lengths.length - 1 && left > lengths[k]; k++) left -= lengths[k];
    const [ax, az, bx, bz] = [r.line[2 * k], r.line[2 * k + 1], r.line[2 * k + 2], r.line[2 * k + 3]];
    const t = lengths[k] ? left / lengths[k] : 0;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const d = Math.hypot(x, z);
    if (d >= best) continue;
    best = d;
    const [along, against] = r.lanes;
    const yaw = Math.atan2(bx - ax, bz - az) + (along ? 0 : Math.PI);
    // two-way: the line is the middle of the street, so a quarter of its width to the right of the way one faces
    const aside = along && against ? r.width / 4 : 0;
    const low = r.y?.[k] ?? 0;
    const y = low + ((r.y?.[k + 1] ?? low) - low) * t;
    spawn = [x - Math.cos(yaw) * aside, y + DROP, z + Math.sin(yaw) * aside, yaw];
  }
  return spawn;
}
