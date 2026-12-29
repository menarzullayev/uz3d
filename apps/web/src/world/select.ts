/**
 * Which tiles of the city to draw, in what order to load them and which to throw away. No three.js and no network
 * here, so that it can be tested alone.
 */
import { LEVELS, TILE, type TileId, tileBounds, tileKey } from '@uz3d/core';

export interface View {
  /** Where the camera is and where it looks, along the ground. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Nothing is drawn beyond this, metres. */
  far: number;
  /** A tile is split into four while it is closer than its side times this. */
  detail: number;
  /** How high above the ground it is, metres: from up there everything is farther away. */
  up?: number;
}

/** From a point to the nearest point of the tile. */
export function distance(t: TileId, x: number, z: number): number {
  const b = tileBounds(t);
  return Math.hypot(Math.max(b.x - x, 0, x - b.x - b.size), Math.max(b.z - z, 0, z - b.z - b.size));
}

const children = (t: TileId): TileId[] =>
  [0, 1, 2, 3].map((i) => ({ level: t.level - 1, ix: t.ix * 2 + (i % 2), iz: t.iz * 2 + (i >> 1) }));

const split = (t: TileId, view: View) =>
  t.level > 0 && Math.hypot(distance(t, view.x, view.z), view.up ?? 0) < TILE * 2 ** t.level * view.detail;

function roots(view: View): TileId[] {
  const level = LEVELS - 1;
  const size = TILE * 2 ** level;
  const out: TileId[] = [];
  for (let ix = Math.floor((view.x - view.far) / size); ix * size <= view.x + view.far; ix++)
    for (let iz = Math.floor((view.z - view.far) / size); iz * size <= view.z + view.far; iz++) {
      const t = { level, ix, iz };
      if (distance(t, view.x, view.z) <= view.far) out.push(t);
    }
  return out;
}

export interface Plan {
  /** Draw these: loaded, and no two of them over the same ground. */
  show: TileId[];
  /** Load these, the most urgent first. */
  load: TileId[];
  /** Keys of loaded tiles that this view wants, drawn or waiting for their neighbours: not to be unloaded. */
  keep: Set<string>;
}

/**
 * `exists` says whether the city has a tile, `has` whether it is loaded, `drawn` what was shown last time. While the
 * finer tiles of a place are on their way the coarser one stays, and the other way round, so that nothing pops out of
 * sight.
 */
export function plan(
  view: View,
  exists: (t: TileId) => boolean,
  has: (key: string) => boolean,
  drawn: ReadonlySet<string> = new Set(),
): Plan {
  const show: TileId[] = [];
  const load: { t: TileId; rank: number }[] = [];
  const keep = new Set<string>();
  /** Nearer first, and what is ahead before what is behind; a stand-in before the finer tiles under it. */
  const want = (t: TileId) => {
    const b = tileBounds(t);
    const [cx, cz] = [b.x + b.size / 2 - view.x, b.z + b.size / 2 - view.z];
    const ahead = (cx * view.dx + cz * view.dz) / (Math.hypot(cx, cz) || 1);
    load.push({ t, rank: (distance(t, view.x, view.z) + 100) * (2 - ahead) * (1 + 0.1 * (LEVELS - 1 - t.level)) });
  };
  /** What is loaded under `t`, finer than it, and whether that covers all of it. */
  const finer = (t: TileId): { tiles: TileId[]; whole: boolean } => {
    const tiles: TileId[] = [];
    let whole = true;
    let any = false;
    for (const c of t.level ? children(t) : []) {
      // What lies beyond the view is not needed.
      if (!exists(c) || distance(c, view.x, view.z) > view.far) continue;
      any = true;
      if (has(tileKey(c))) tiles.push(c);
      else {
        const under = finer(c);
        tiles.push(...under.tiles);
        whole &&= under.whole;
      }
    }
    return { tiles, whole: any && whole };
  };
  /** Fills `show` for this tile's ground; false if a part of it stays bare. */
  const visit = (t: TileId): boolean => {
    if (!exists(t) || distance(t, view.x, view.z) > view.far) return true;
    const key = tileKey(t);
    const loaded = has(key);
    if (!split(t, view)) {
      if (loaded) {
        show.push(t);
        keep.add(key);
        return true;
      }
      want(t);
      const stand = finer(t);
      show.push(...stand.tiles);
      return stand.whole;
    }
    const mark = show.length;
    let whole = true;
    for (const c of children(t)) whole = visit(c) && whole;
    if (whole) return true;
    // Some part is missing: the parent stands in for all four, unless that would take away detail already on screen;
    // then a far tile that is late leaves its own small gap.
    if (loaded && !show.slice(mark).some((s) => drawn.has(tileKey(s)))) {
      show.length = mark;
      show.push(t);
      return true;
    }
    if (!loaded) want(t);
    return false;
  };
  for (const t of roots(view)) visit(t);
  return { show, load: load.sort((a, b) => a.rank - b.rank).map((l) => l.t), keep };
}

/**
 * The keys to unload so that what stays fits the budget: the ones not drawn for the longest first. What is in `needed`
 * is never dropped.
 */
export function evict(
  loaded: Iterable<[key: string, bytes: number, used: number]>,
  needed: Set<string>,
  budget: number,
): string[] {
  const all = [...loaded];
  let total = all.reduce((sum, [, bytes]) => sum + bytes, 0);
  const out: string[] = [];
  for (const [key, bytes] of all.filter(([key]) => !needed.has(key)).sort((a, b) => a[2] - b[2])) {
    if (total <= budget) break;
    total -= bytes;
    out.push(key);
  }
  return out;
}
