/**
 * Bus stops, bus routes and metro lines, `<assets>/city/transit.json`, in world metres like places.json, for the traffic.
 * A route that does not join up into one line, or has a way outside the city's clip, is left out and counted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { toWorld } from '@uz3d/core';
import { assets, docker, sourceFile } from './env.ts';
import { fromCyrillic, newLatin, SPELT } from './names.ts';
import { type Osm, type OsmRelation, parseOpl } from './opl.ts';
import { simple } from './overview.ts';

export interface Stop {
  id: string;
  x: number;
  z: number;
  name: string;
}
export interface Transit {
  format: 1;
  stops: Stop[];
  /** `path` is [x, z, ...] and `stops` are ids of `stops`, both in the order the bus goes. */
  bus: { ref: string; name: string; path: number[]; stops: string[] }[];
  /** One direction of each line. */
  metro: {
    ref: string;
    name: string;
    colour?: string;
    path: number[];
    stations: Omit<Stop, 'id'>[];
  }[];
}

const round = (v: number) => Math.round(v * 10) / 10;
/** The metro lines as they are called: the map names three of them in Russian or English. */
const LINES: Record<string, string> = { 1: 'Çilonzor', 2: 'Özbekiston', 3: 'Yunusobod', 4: 'Halqa yöli' };
/** A stop mapped farther than this from its route's line, metres, is not on it: the mapping is wrong. */
const OFF = 100;
/** Any script, letters of one script that look like the other's included, in the app's alphabet. */
const latin = (text: string) => {
  const spelt = newLatin(text);
  return /\p{Script=Cyrillic}/u.test(spelt) ? fromCyrillic(spelt) : spelt;
};
/** How far a place is from a line [x, z, ...], metres. */
function away({ x, z }: { x: number; z: number }, path: number[]) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 2; i < path.length; i += 2) {
    const [ax, az, bx, bz] = [path[i - 2], path[i - 1], path[i], path[i + 1]];
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1)),
    );
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return best;
}

/** The node ids of ways travelled one after another, or nothing when they do not join up. */
export function chain(ways: number[][]): number[] | undefined {
  if (!ways.length) return;
  const closed = (way: number[]) => way[0] === way.at(-1);
  const [start, second] = ways;
  let out = [...start];
  if (second && closed(start)) out = start.filter((n) => second.includes(n)).slice(0, 1);
  // Which way round the first one is taken is told by the second.
  else if (second?.includes(start[0]) && !second.includes(start.at(-1) as number)) out.reverse();
  for (let i = 1; i < ways.length; i++) {
    const way = ways[i];
    const end = out.at(-1) as number;
    if (closed(way)) {
      // A roundabout: round it the way it runs, as far as where the next way leaves it.
      const at = way.indexOf(end);
      if (at < 0) return;
      const ring = [...way.slice(at, -1), ...way.slice(0, at + 1)];
      const exit = ring.findIndex((n, k) => k > 0 && ways[i + 1]?.includes(n));
      for (const n of ring.slice(1, exit + 1)) out.push(n);
    } else if (way[0] === end) for (const n of way.slice(1)) out.push(n);
    else if (way.at(-1) === end) for (const n of way.toReversed().slice(1)) out.push(n);
    else return;
  }
  return out;
}

export function transit(osm: Osm) {
  const ways = new Map(osm.ways.map((w) => [w.id, w]));
  const dropped = { missing: 0, broken: 0, stopless: 0 };
  const stops = new Map<string, Stop>();
  const named = (name = '') => {
    // A former name kept in brackets is no part of what is on the sign.
    const spelt = latin(name.replace(/ \(.*\)$/, ''));
    return SPELT[spelt] ?? spelt;
  };
  const world = (node: number) => {
    const at = osm.points.get(node);
    return at && toWorld(...at);
  };
  /** A stop mapped as a point, or as the ground of its platform. */
  const stop = (type: string, ref: number): Stop | undefined => {
    const way = type === 'w' ? ways.get(ref) : undefined;
    const at = (way ? way.nodes : [ref]).map(world).filter((p) => p !== undefined);
    if (!at.length || type === 'r') return;
    const tags = way?.tags ?? osm.nodeTags.get(ref) ?? {};
    return {
      id: `${type}${ref}`,
      x: round(at.reduce((sum, p) => sum + p.x, 0) / at.length),
      z: round(at.reduce((sum, p) => sum + p.z, 0) / at.length),
      name: named(tags['name:uz'] ?? tags.name),
    };
  };
  for (const [node, tags] of osm.nodeTags)
    if (tags.highway === 'bus_stop') {
      const one = stop('n', node);
      if (one) stops.set(one.id, one);
    }

  /** The line a route runs along, or nothing, counted by why. */
  const line = ({ members }: OsmRelation) => {
    const run = members.filter((m) => m.type === 'w' && !/^(stop|platform)/.test(m.role)).map((m) => ways.get(m.ref));
    const nodes = run.every((w) => w !== undefined) ? chain(run.map((w) => w.nodes)) : null;
    const at = nodes?.map(world);
    if (nodes === null || at?.some((p) => !p)) dropped.missing++;
    else if (!at || at.length < 2) dropped.broken++;
    else
      return simple(
        at.map((p): [number, number] => [(p as { x: number }).x, (p as { z: number }).z]),
        1,
      ).flatMap(([x, z]) => [round(x), round(z)]);
  };
  /** Where people wait; a route that maps no platforms has where the vehicle stops. */
  const waits = ({ members }: OsmRelation) => {
    const role = members.some((m) => m.role.startsWith('platform')) ? 'platform' : 'stop';
    return members.filter((m) => m.role.startsWith(role)).flatMap((m) => stop(m.type, m.ref) ?? []);
  };

  const bus: Transit['bus'] = [];
  const metro = new Map<string, Transit['metro'][number]>();
  for (const route of osm.relations.toSorted((a, b) => a.id - b.id)) {
    const { route: kind, ref = '', name = '', colour } = route.tags;
    if (kind === 'bus') {
      const run = line(route);
      if (!run) continue;
      const own = waits(route).filter((s) => away(s, run) <= OFF);
      if (own.length < 2) {
        dropped.stopless++;
        continue;
      }
      for (const one of own) stops.set(one.id, one);
      const number = latin(ref);
      const given = route.tags['name:uz'] ?? name;
      // A name in Russian is not spelt over: its ends say the same in the city's own words.
      const ends = [own[0].name, own.at(-1)?.name].filter(Boolean).join(' => ');
      const written = /\p{Script=Cyrillic}{2}/u.test(given) ? `${number} avtobus: ${ends}` : latin(given);
      bus.push({ ref: number, name: written, path: run, stops: own.map((s) => s.id) });
    } else if (kind === 'subway' && !metro.has(ref)) {
      const run = line(route);
      if (!run) continue;
      const stations = route.members
        .filter((m) => m.role.startsWith('stop'))
        .flatMap((m) => stop(m.type, m.ref) ?? [])
        .map(({ id: _, ...station }) => station);
      metro.set(ref, { ref, name: LINES[ref] ?? latin(route.tags['name:uz'] ?? name), colour, path: run, stations });
    }
  }
  const file: Transit = { format: 1, stops: [...stops.values()], bus, metro: [...metro.values()] };
  return { file, dropped };
}

async function main() {
  const start = performance.now();
  const stage = (n: number, name: string) =>
    console.log(`Progress: ${n}/2 ${name}, elapsed ${((performance.now() - start) / 1000).toFixed(0)} s`);
  const work = path.join(assets, 'build', 'city', 'transit-work');
  fs.mkdirSync(work, { recursive: true });

  stage(1, 'routes and stops out of the OSM clip');
  docker(work, [
    'sh',
    '-c',
    `osmium tags-filter /src/${sourceFile('osm-city')} r/route=bus,subway n/highway=bus_stop -o /tmp/t.pbf --overwrite && ` +
      'osmium cat /tmp/t.pbf -f opl,add_metadata=false -o /out/t.opl --overwrite',
  ]);

  stage(2, 'joining the routes');
  const { file, dropped } = transit(parseOpl(fs.readFileSync(path.join(work, 't.opl'), 'utf8')));
  const text = JSON.stringify(file);
  fs.mkdirSync(path.join(assets, 'city'), { recursive: true });
  fs.writeFileSync(path.join(assets, 'city', 'transit.json'), text);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(
    `transit.json: ${file.stops.length} stops, ${file.bus.length} bus routes, ${file.metro.length} metro lines ` +
      `(${file.metro.map((m) => m.stations.length).join('+')} stations), left out ${dropped.missing} with a way ` +
      `outside the clip, ${dropped.broken} that do not join up and ${dropped.stopless} with fewer than two stops, ` +
      `${(Buffer.byteLength(text) / 1000).toFixed(0)} kB`,
  );
}

if (import.meta.main) await main();
