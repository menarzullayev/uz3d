// A street race as the one racing sees it: the server's words folded into one state, and the figures on the screen.
// Nothing here touches the page.
import type { RaceNews } from '@uz3d/core/protocol';
import type { RaceTrack } from '@uz3d/core/rules/tracks';

export interface RaceState {
  track: string;
  phase: 'lobby' | 'grid' | 'run' | 'done' | 'out';
  /** The server's time, ms. */
  startAt: number;
  /** Everybody in it, by their numbers; in a run the leader first. */
  ids: number[];
  lap: number;
  /** The next gate to pass. */
  gate: number;
  ms?: number;
  place?: number;
  best?: 'week' | 'all';
  why?: 'left' | 'early' | 'time';
  results?: { id: number; ms: number | null }[];
}

export function afterRace(s: RaceState | undefined, n: RaceNews): RaceState | undefined {
  const joining = n.state === 'open' || n.state === 'grid';
  // only a lobby or a grid begins a race: anything else about another track is a late word
  if (!joining && s?.track !== n.track) return s;
  const over = s?.phase === 'done' || s?.phase === 'out';
  const was: RaceState =
    s && s.track === n.track && !(joining && over)
      ? s
      : { track: n.track, phase: 'lobby', startAt: 0, ids: [], lap: 1, gate: 1 };
  switch (n.state) {
    case 'open':
      return { ...was, phase: 'lobby', startAt: n.startAt, ids: n.ids };
    case 'grid':
      return { ...was, phase: 'grid', startAt: n.startAt };
    case 'run':
      // the others go on after one's own finish
      return over ? { ...was, ids: n.order } : { ...was, phase: 'run', lap: n.lap, gate: n.gate, ids: n.order };
    case 'done':
      return { ...was, phase: 'done', ms: n.ms, place: n.place, best: n.best ?? was.best };
    case 'results':
      return { ...was, results: n.list };
    case 'out':
      return { ...was, phase: 'out', why: n.why };
  }
}

/** One's place among those racing; undefined until the server has named them. */
export function place(s: RaceState, me: number | undefined): { place: number; of: number } | undefined {
  const i = me === undefined ? -1 : s.ids.indexOf(me);
  return i < 0 ? undefined : { place: i + 1, of: s.ids.length };
}

/** Metres from the start to the finish, straight from gate to gate. */
export function lengthOf({ kind, laps, gates }: RaceTrack): number {
  let lap = 0;
  for (let i = 1; i < gates.length; i++)
    lap += Math.hypot(gates[i]!.x - gates[i - 1]!.x, gates[i]!.z - gates[i - 1]!.z);
  if (kind === 'circuit') lap += Math.hypot(gates[0]!.x - gates.at(-1)!.x, gates[0]!.z - gates.at(-1)!.z);
  return lap * laps;
}

/** The shape of a track as SVG points in a 40×40 box, north up as on the map. */
export function outline({ gates }: RaceTrack): string {
  const xs = gates.map((g) => g.x);
  const zs = gates.map((g) => g.z);
  const [x0, z0] = [Math.min(...xs), Math.min(...zs)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...zs) - z0];
  const k = 36 / Math.max(w, h, 1);
  const at = (v: number, size: number) => Math.round((2 + (36 - size * k) / 2 + v * k) * 10) / 10;
  return gates.map((g) => `${at(g.x - x0, w)},${at(g.z - z0, h)}`).join(' ');
}

/** 1:23.4 */
export function raceTime(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const s = Math.floor(tenths / 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
}
