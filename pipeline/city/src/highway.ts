/** What a highway way is for the game: who may use it, its lanes, width and speed limit. */
import type { Tags } from './opl.ts';

/** Lanes each way, speed limit in km/h and lane width in metres when the map says nothing. */
const DRIVE: Record<string, [number, number, number]> = {
  motorway: [3, 100, 3.75],
  motorway_link: [1, 60, 3.5],
  trunk: [2, 70, 3.5],
  trunk_link: [1, 50, 3.5],
  primary: [2, 70, 3.5],
  primary_link: [1, 50, 3.5],
  secondary: [2, 60, 3.5],
  secondary_link: [1, 40, 3.5],
  tertiary: [1, 60, 3.5],
  tertiary_link: [1, 40, 3.5],
  unclassified: [1, 40, 3.25],
  residential: [1, 30, 3],
  living_street: [1, 20, 2.75],
  service: [1, 20, 2.5],
  road: [1, 30, 3],
  busway: [1, 40, 3.5],
};
/** Ways for people only, with their width. */
const WALK: Record<string, number> = {
  footway: 2,
  path: 1.5,
  cycleway: 2.5,
  pedestrian: 6,
  steps: 2,
  track: 3,
  corridor: 2,
  bridleway: 2,
};

export interface Highway {
  kind: string;
  /** False for ways that cars may not use. */
  drive: boolean;
  /** Lanes along the way and against it; both zero for people only. */
  lanes: [number, number];
  width: number;
  speed: number;
}

const count = (v: string | undefined) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 12 ? n : undefined;
};
const metres = (v: string | undefined) => {
  const n = Number.parseFloat(v ?? '');
  return n > 0.5 && n < 80 ? n : undefined;
};

export function highway(tags: Tags): Highway | undefined {
  const kind = tags.highway;
  if (tags.area === 'yes') return undefined; // a square, not a line
  if (kind in WALK) return { kind, drive: false, lanes: [0, 0], width: metres(tags.width) ?? WALK[kind], speed: 5 };
  if (!(kind in DRIVE)) return undefined; // under construction, platforms and the like
  const [each, limit, laneWidth] = DRIVE[kind];
  const oneway =
    tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === 'true'
      ? 1
      : tags.oneway === '-1' || tags.oneway === 'reverse'
        ? -1
        : tags.oneway === 'no'
          ? 0
          : tags.junction === 'roundabout' || tags.junction === 'circular' || kind.startsWith('motorway')
            ? 1
            : 0;
  const total = count(tags.lanes);
  const forward = count(tags['lanes:forward']);
  const backward = count(tags['lanes:backward']);
  let lanes: [number, number];
  if (oneway === 1) lanes = [total ?? forward ?? each, 0];
  else if (oneway === -1) lanes = [0, total ?? backward ?? each];
  else if (forward || backward)
    lanes = [forward ?? Math.max(1, (total ?? 0) - backward!), backward ?? Math.max(1, (total ?? 0) - forward!)];
  else if (total && total > 1) lanes = [Math.ceil(total / 2), Math.floor(total / 2)];
  // One lane in both directions is a narrow street where cars give way: both directions stay open.
  else lanes = total === 1 ? [1, 1] : [each, each];
  // The most specific permission wins.
  const closed = (tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle ?? tags.access) === 'no';
  const speed = Number.parseInt(tags.maxspeed ?? '', 10);
  return {
    kind,
    drive: !closed,
    lanes,
    width: metres(tags.width) ?? (total === 1 ? 1 : lanes[0] + lanes[1]) * laneWidth,
    speed: speed >= 5 && speed <= 130 ? speed : limit,
  };
}
