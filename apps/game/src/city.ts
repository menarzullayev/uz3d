// What the server runs on when it is not told, decided from the files that are there; and where somebody without a
// last place starts in the whole city.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cityManifest } from '@uz3d/core';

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

/** The `version` of the city's manifest, or nothing when it cannot be read: then no page is asked to reload. */
export function cityVersion(assets: string, say: (line: string) => void): string | undefined {
  try {
    return cityManifest.parse(JSON.parse(readFileSync(path.join(assets, 'city', 'manifest.json'), 'utf8'))).version;
  } catch (e) {
    say(`city: the manifest is not readable, ${(e as Error).message}`);
  }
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

/** A car needs this much room to appear, metres. */
export const ROOM = 8;
/** Places for that are this far apart along a street, and as far from its ends. */
const EVERY = 10;
/** Somebody this much higher or lower is on a bridge or under it, not in the way. */
const LEVEL = 3;
const CELL = 100;
/** How far a free place is looked for, in cells. */
const RINGS = 30;

const fits = (r: Street) => r.drive && !r.bridge && !r.tunnel && KINDS.has(r.kind);
const lengths = (r: Street) => {
  const all: number[] = [];
  for (let i = 0; i + 3 < r.line.length; i += 2)
    all.push(Math.hypot(r.line[i + 2] - r.line[i], r.line[i + 3] - r.line[i + 1]));
  return all;
};

/** `metres` along a street, in the right-hand lane of the way `forward` says, facing it. */
function at(r: Street, pieces: number[], metres: number, forward: boolean): Spawn {
  let k = 0;
  let left = metres;
  for (; k < pieces.length - 1 && left > pieces[k]; k++) left -= pieces[k];
  const [ax, az, bx, bz] = [r.line[2 * k], r.line[2 * k + 1], r.line[2 * k + 2], r.line[2 * k + 3]];
  const t = pieces[k] ? left / pieces[k] : 0;
  const x = ax + (bx - ax) * t;
  const z = az + (bz - az) * t;
  const yaw = Math.atan2(bx - ax, bz - az) + (forward ? 0 : Math.PI);
  // two-way: the line is the middle of the street, so a quarter of its width to the right of the way one faces
  const aside = r.lanes[0] && r.lanes[1] ? r.width / 4 : 0;
  const low = r.y?.[k] ?? 0;
  const y = low + ((r.y?.[k + 1] ?? low) - low) * t;
  return [x - Math.cos(yaw) * aside, y + DROP, z + Math.sin(yaw) * aside, yaw];
}

/** The middle of the street nearest the middle of the city: on the ground, in the right-hand lane, facing its way. */
export function streetSpawn(roads: Street[]): Spawn | undefined {
  let best = Number.POSITIVE_INFINITY;
  let spawn: Spawn | undefined;
  for (const r of roads) {
    if (!fits(r)) continue;
    const pieces = lengths(r);
    const long = pieces.reduce((a, b) => a + b, 0);
    if (long < LONG) continue;
    // the point half way along it, away from the crossings at its ends
    const here = at(r, pieces, long / 2, r.lanes[0] > 0);
    const d = Math.hypot(here[0], here[2]);
    if (d >= best) continue;
    best = d;
    spawn = here;
  }
  return spawn;
}

const cell = (i: number, j: number) => i * 100_000 + j;
interface Somebody {
  x: number;
  y: number;
  z: number;
}

/**
 * Keeps cars from appearing inside one another: the wanted place if nobody is within `ROOM` of it, else the free
 * place on a street nearest to it, facing the way of its lane.
 */
export function startPlaces(roads: Street[]) {
  // x, y, z and yaw in turn, by the square of the map they are in
  const places = new Map<number, number[]>();
  for (const r of roads) {
    if (!fits(r)) continue;
    const pieces = lengths(r);
    const long = pieces.reduce((a, b) => a + b, 0);
    for (let m = EVERY, n = 0; m <= long - EVERY; m += EVERY, n++) {
      // both ways of a two-way street in turn
      const place = at(r, pieces, m, r.lanes[1] ? r.lanes[0] > 0 && n % 2 === 0 : true);
      const k = cell(Math.floor(place[0] / CELL), Math.floor(place[2] / CELL));
      let list = places.get(k);
      if (!list) places.set(k, (list = []));
      list.push(...place);
    }
  }
  return (wanted: Spawn, others: Iterable<Somebody>): Spawn => {
    const stand = new Map<number, Somebody[]>();
    for (const o of others) {
      const k = cell(Math.floor(o.x / ROOM), Math.floor(o.z / ROOM));
      const list = stand.get(k);
      if (list) list.push(o);
      else stand.set(k, [o]);
    }
    const taken = (x: number, y: number, z: number) => {
      const i = Math.floor(x / ROOM);
      const j = Math.floor(z / ROOM);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++)
          for (const o of stand.get(cell(a, b)) ?? [])
            if (Math.hypot(o.x - x, o.z - z) < ROOM && Math.abs(o.y - y) < LEVEL) return true;
      return false;
    };
    const [x, y, z] = wanted;
    if (!taken(x, y, z)) return wanted;
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    let best: Spawn = wanted;
    let near = Number.POSITIVE_INFINITY;
    // rings of squares outwards; what lies beyond ring n is at least n squares away
    for (let n = 0; n <= RINGS && near > (n - 1) * CELL; n++)
      for (let i = ci - n; i <= ci + n; i++)
        for (let j = cj - n; j <= cj + n; j += i === ci - n || i === ci + n ? 1 : 2 * n) {
          const list = places.get(cell(i, j)) ?? [];
          for (let p = 0; p < list.length; p += 4) {
            const d = Math.hypot(list[p] - x, list[p + 2] - z);
            if (d < near && !taken(list[p], list[p + 1], list[p + 2])) {
              near = d;
              best = [list[p], list[p + 1], list[p + 2], list[p + 3]];
            }
          }
        }
    return best;
  };
}
