/** OSM buildings, with their tags, plus the machine-drawn footprints that OSM does not have yet. */
import { toWorld } from '@uz3d/core';
import { type HeightSource, heightFor, type Kind, kindOf, levelsOf, type Roof, roofFor, startOf } from './classify.ts';
import type { Tags } from './opl.ts';
import { area, Buckets, bounds, boxiness, centroid, covered, fill } from './shapes.ts';

export interface Footprint {
  /** `w<id>` or `r<id>` from OSM; `o<id>` from Overture. */
  id: string;
  tags: Tags;
  /** Outer ring first, then holes. */
  rings: number[][];
}
export interface Building {
  id: string;
  kind: Kind;
  levels: number;
  height: number;
  /** Ground level at its lowest corner. */
  base: number;
  /** Height above the base where it starts, for parts that hang or sit on others. */
  from: number;
  roof: Roof;
  source: HeightSource;
  name?: string;
  rings: number[][];
}

const ring = (points: [number, number][]) => {
  const out: number[] = [];
  // GeoJSON and WKT repeat the first point at the end.
  for (const [lon, lat] of points.slice(0, -1)) {
    const { x, z } = toWorld(lon, lat);
    out.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100);
  }
  return out;
};

/** A line of `osmium export -f geojsonseq -u type_id`; an area id is twice the way id, or one more for a relation. */
export function fromOsmium(line: string): Footprint[] {
  const f = JSON.parse(line);
  const tags = f.properties as Tags;
  for (const key of ['building', 'building:part']) if (tags[key] === 'no') delete tags[key];
  // The filtered file also holds the member ways of building relations, which need not be buildings themselves.
  if (!tags.building && !tags['building:part']) return [];
  const n = Number(f.id.slice(1));
  const id = n % 2 ? `r${(n - 1) / 2}` : `w${n / 2}`;
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return polygons.flatMap((polygon: [number, number][][], i: number) => {
    const rings = polygon.map(ring).filter((r) => r.length >= 6);
    return rings.length ? [{ id: polygons.length > 1 ? `${id}.${i}` : id, tags, rings }] : [];
  });
}

/** `POLYGON ((x y, ...), (...))` or `MULTIPOLYGON (((...)), ...)` in degrees. */
export function fromWkt(id: string, wkt: string): Footprint[] {
  const polygons = wkt.startsWith('MULTIPOLYGON') ? wkt.split(/(?<=\)\))\s*,\s*(?=\(\()/) : [wkt];
  return polygons.flatMap((polygon, i) => {
    const rings = [...polygon.matchAll(/\(([^()]+)\)/g)]
      .map((m) => ring(m[1].split(',').map((p) => p.trim().split(/\s+/).map(Number) as [number, number])))
      .filter((r) => r.length >= 6);
    return rings.length ? [{ id: polygons.length > 1 ? `${id}.${i}` : id, tags: {}, rings }] : [];
  });
}

/** Tags that say little about the use, so that floors may be borrowed from a neighbour with another of them. */
const VAGUE = ['yes', 'house', 'detached', 'apartments', 'residential'];

/**
 * `others` are taken only where OSM has nothing: less than a quarter of one lies on OSM buildings and it does not
 * swallow one of them. A building mostly drawn in parts is drawn by its parts.
 */
export function merge(osm: Footprint[], others: Footprint[], ground: (x: number, z: number) => number) {
  const own = new Buckets<Footprint>(64);
  const parts = new Buckets<Footprint>(64);
  for (const f of osm) {
    own.add(f.rings[0], f);
    if (f.tags['building:part']) parts.add(f.rings[0], f);
  }
  const nearby = (grid: Buckets<Footprint>, f: Footprint) => new Set(grid.near(...bounds(f.rings[0])));
  const added = others.filter((f) => {
    const near = [...nearby(own, f)];
    if (!near.length) return true;
    if (
      covered(
        fill(f.rings),
        near.map((o) => o.rings),
      ) > 0.25
    )
      return false;
    return !near.some((o) => covered(fill(o.rings), [f.rings]) > 0.5);
  });
  const hasParts = (f: Footprint) => {
    if (!f.tags.building || f.tags['building:part']) return false;
    const inside = [...nearby(parts, f)];
    return (
      inside.length > 0 &&
      covered(
        fill(f.rings),
        inside.map((p) => p.rings),
      ) > 0.5
    );
  };
  const all = [...osm.filter((f) => !hasParts(f)), ...added]
    // Of two with the same outline the one with courtyards is kept.
    .sort((a, b) => b.rings.length - a.rings.length)
    .map((f) => ({
      f,
      c: centroid(f.rings[0]),
      size: Math.abs(area(f.rings[0])) - f.rings.slice(1).reduce((sum, r) => sum + Math.abs(area(r)), 0),
    }));

  // Floors that are known, to lend to similar neighbours.
  const known = new Buckets<{ c: [number, number]; size: number; levels: number; tagged: string }>(256);
  for (const { f, c, size } of all) {
    const levels = levelsOf(f.tags);
    if (levels) known.add([...c], { c, size, levels, tagged: f.tags.building ?? 'yes' });
  }
  const nearLevels = (c: [number, number], size: number, tagged: string) => {
    const found: number[] = [];
    for (const k of known.near(c[0] - 200, c[1] - 200, c[0] + 200, c[1] + 200))
      if (
        k.size / size > 0.6 &&
        k.size / size < 1.7 &&
        Math.hypot(k.c[0] - c[0], k.c[1] - c[1]) < 200 &&
        (tagged === 'yes' || k.tagged === tagged || (VAGUE.includes(tagged) && VAGUE.includes(k.tagged)))
      )
        found.push(k.levels);
    return found.length >= 2 ? found.sort((a, b) => a - b)[found.length >> 1] : undefined;
  };

  const buildings: Building[] = [];
  // The same outline drawn twice (a relation and its way both tagged) would flicker.
  const outlines = new Set<string>();
  for (const { f, c, size } of all) {
    if (size < 4) continue; // smaller than a kiosk: a mapping slip
    const tagged = f.tags.building ?? f.tags['building:part'] ?? 'yes';
    if (!f.tags['building:part']) {
      const outline = `${Math.round(c[0])},${Math.round(c[1])},${Math.round(Math.abs(area(f.rings[0])))}`;
      if (outlines.has(outline)) continue;
      outlines.add(outline);
    }
    const near = levelsOf(f.tags) ? undefined : nearLevels(c, size, tagged);
    const kind = kindOf(f.tags, size, levelsOf(f.tags) ?? near);
    let { levels, height, source } = heightFor(f.tags, kind, near);
    let base = ground(...c);
    for (let i = 0; i < f.rings[0].length; i += 2) base = Math.min(base, ground(f.rings[0][i], f.rings[0][i + 1]));
    const each = height / levels;
    let from = startOf(f.tags) ?? Math.max(0, Number.parseInt(f.tags['building:min_level'] ?? '', 10) || 0) * each;
    if (from >= height) {
      // A measured height below the start is a contradiction; a guessed one only means the part sits higher.
      if (source === 'height') from = 0;
      else {
        levels += Math.round(from / each);
        height = Math.round((from + height) * 10) / 10;
      }
    }
    buildings.push({
      id: f.id,
      kind,
      levels,
      height,
      base: Math.round(base * 100) / 100,
      from: Math.round(from * 10) / 10,
      roof: roofFor(f.tags, kind, boxiness(f.rings[0]) > 0.82),
      source,
      name: f.tags['name:uz'] ?? f.tags.name,
      rings: f.rings,
    });
  }
  return { buildings, added: added.length, dropped: others.length - added.length };
}
