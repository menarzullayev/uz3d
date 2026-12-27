/** Streets the map left without a name take it from the houses that give them as their address. */
import { toWorld } from '@uz3d/core';
import type { Edge } from './graph.ts';
import { written } from './names.ts';
import type { Osm } from './opl.ts';
import { streetName } from './streets.ts';

/** A house farther than this from a way says nothing about its name, metres. */
const REACH = 40;
/** A house this near a street that already has the name belongs to that street. */
const OWN = 60;
const CELL = 64;
/** What a house calls its street when it names a quarter or a neighbourhood instead, as written. */
const QUARTER = /kvartal|mavze|massiv|mahalla|mikrorayon|hudud|şaharça|(?<!\p{L})(mfy|da[hx]a(si)?)(?!\p{L})/iu;

/** A name without the word for the kind of way, to tell whether two name the same street. */
const bare = (name: string) =>
  (streetName(written(name)) ?? '')
    .toLowerCase()
    .replace(/(tor |berk |şoh )?köça(si)?|prospekti|şosse(si)?|street|avenue/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** How far a place is from the line of a way. */
function away(line: number[], x: number, z: number) {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 2; i < line.length; i += 2) {
    const [ax, az, vx, vz] = [line[i - 2], line[i - 1], line[i] - line[i - 2], line[i + 1] - line[i - 1]];
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return best;
}

/**
 * Names every nameless drivable way that at least two houses, and two in three of those next to it, call the same.
 * Gives the number of pieces named.
 */
export function nameByAddresses(osm: Osm, edges: Edge[]) {
  const cells = new Map<string, Edge[]>();
  for (const edge of edges) {
    if (!edge.drive || edge.bridge || edge.tunnel) continue;
    const keys = new Set<string>();
    for (let i = 0; i < edge.line.length; i += 2)
      keys.add(`${Math.floor(edge.line[i] / CELL)},${Math.floor(edge.line[i + 1] / CELL)}`);
    for (const key of keys) {
      const list = cells.get(key);
      if (list) list.push(edge);
      else cells.set(key, [edge]);
    }
  }

  const houses: [number, number, string][] = [];
  const at = (n: number) => toWorld(...osm.points.get(n)!);
  const add = (street: string | undefined, nodes: number[]) => {
    const known = nodes.filter((n) => osm.points.has(n)).map(at);
    if (!street || QUARTER.test(written(street)) || !known.length) return;
    const mean = (v: 'x' | 'z') => known.reduce((sum, p) => sum + p[v], 0) / known.length;
    houses.push([mean('x'), mean('z'), street]);
  };
  for (const [n, tags] of osm.nodeTags) add(tags['addr:street'], [n]);
  for (const way of osm.ways) if (!way.tags.highway) add(way.tags['addr:street'], way.nodes);

  const way = (edge: Edge) => edge.id.split(':')[0];
  /** For each nameless way, how many of its houses say each name, by the name without "street". */
  const said = new Map<string, Map<string, { houses: number; name: string }>>();
  for (const [x, z, street] of houses) {
    const key = bare(street);
    let nearest: Edge | undefined;
    let least = REACH;
    let taken = false;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const edge of cells.get(`${Math.floor(x / CELL) + dx},${Math.floor(z / CELL) + dz}`) ?? []) {
          const d = away(edge.line, x, z);
          if (d < least) [nearest, least] = [edge, d];
          if (d < OWN && edge.name && bare(edge.name) === key) taken = true;
        }
    if (!nearest || nearest.name || taken || !key) continue;
    const names = said.get(way(nearest)) ?? new Map();
    said.set(way(nearest), names);
    const name = names.get(key) ?? { houses: 0, name: street };
    name.houses++;
    names.set(key, name);
  }

  let named = 0;
  for (const edge of edges) {
    const names = [...(said.get(way(edge))?.values() ?? [])];
    const [first] = names.sort((a, b) => b.houses - a.houses);
    if (edge.name || !first || first.houses < 2 || first.houses * 3 < names.reduce((s, n) => s + n.houses, 0) * 2)
      continue;
    edge.name = first.name;
    named++;
  }
  return named;
}
