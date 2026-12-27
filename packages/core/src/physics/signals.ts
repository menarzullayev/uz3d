/**
 * Traffic lights. What a light shows is a plain function of the place, the direction of travel and the server's clock,
 * so the server and every client agree without a message.
 */

/** Seconds: each of the two crossing directions has half of the cycle, its last second red for everybody. */
export const CYCLE = 60;
const GREEN = 26,
  YELLOW = 3;
/** Speed at which a driver along the main direction meets green after green, m/s. */
export const WAVE = 50 / 3.6;
/** Junction nodes this near a light belong to it: in OSM a light often stands at the stop line. */
const NEAR = 30;

export type Colour = 'green' | 'yellow' | 'red';
/** The junction a light guards: where it is, and the direction of one of its two crossing streets. */
export interface Junction {
  x: number;
  z: number;
  axis: number;
}
export interface SignalRoad {
  nodes: [string, string];
  /** x, z pairs in the world. */
  line: ArrayLike<number>;
  lanes: [number, number];
}

/** Every light of the city by the OSM node it stands at. */
export function junctions(roads: Iterable<SignalRoad>, marked: Iterable<string>) {
  const nodes = new Map<string, { x: number; z: number; out: number[] }>();
  for (const { nodes: ends, line, lanes } of roads) {
    if (!lanes[0] && !lanes[1]) continue;
    const n = line.length / 2;
    for (const [id, i, next] of [
      [ends[0], 0, 1],
      [ends[1], n - 1, n - 2],
    ] as const) {
      let node = nodes.get(id);
      if (!node) nodes.set(id, (node = { x: line[2 * i], z: line[2 * i + 1], out: [] }));
      node.out.push(Math.atan2(line[2 * next] - line[2 * i], line[2 * next + 1] - line[2 * i + 1]));
    }
  }
  const cell = (x: number, z: number) => `${Math.floor(x / NEAR)},${Math.floor(z / NEAR)}`,
    crossings = new Map<string, string[]>();
  for (const [id, { x, z, out }] of nodes) {
    if (out.length < 3) continue;
    const list = crossings.get(cell(x, z));
    if (list) list.push(id);
    else crossings.set(cell(x, z), [id]);
  }
  // Lights that share a junction node are one junction, with one direction for all of them.
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const p = parent.get(id) ?? id;
    return p === id ? id : root(p);
  };
  const lights = [...marked].filter((id) => nodes.has(id));
  for (const id of lights) {
    const { x, z } = nodes.get(id)!;
    for (let i = -1; i < 2; i++)
      for (let k = -1; k < 2; k++)
        for (const other of crossings.get(cell(x + i * NEAR, z + k * NEAR)) ?? []) {
          const o = nodes.get(other)!;
          if (Math.hypot(o.x - x, o.z - z) < NEAR && root(other) !== root(id)) parent.set(root(other), root(id));
        }
  }
  const members = new Map<string, Set<string>>();
  for (const id of [...crossings.values()].flat().concat(lights)) {
    const set = members.get(root(id));
    if (set) set.add(id);
    else members.set(root(id), new Set([id]));
  }
  const out = new Map<string, Junction>();
  const built = new Map<string, Junction>();
  for (const id of lights) {
    const key = root(id);
    let j = built.get(key);
    if (!j) {
      const all = [...members.get(key)!];
      // Away from any crossing (a light for people on foot) the light's own road gives the direction.
      const core = all.filter((m) => nodes.get(m)!.out.length > 2);
      const use = (core.length ? core : all).map((m) => nodes.get(m)!);
      let sin = 0,
        cos = 0,
        x = 0,
        z = 0;
      for (const node of use) {
        x += node.x / use.length;
        z += node.z / use.length;
        // Four times the angle: the two streets of a crossing, both ways, all count as one direction.
        for (const a of node.out) {
          sin += Math.sin(4 * a);
          cos += Math.cos(4 * a);
        }
      }
      built.set(key, (j = { x, z, axis: Math.atan2(sin, cos) / 4 }));
    }
    out.set(id, j);
  }
  return out;
}

/** Seconds into the cycle for who travels with heading `yaw` (atan2(dx, dz)). */
function phase({ x, z, axis }: Junction, yaw: number, t: number) {
  const crossing = Math.abs(Math.round((yaw - axis) / (Math.PI / 2))) % 2,
    // How far along both streets: driving either of them forwards meets the green wave.
    along = (x * (Math.sin(axis) + Math.cos(axis)) + z * (Math.cos(axis) - Math.sin(axis))) / WAVE;
  return (((t - along + (crossing * CYCLE) / 2) % CYCLE) + CYCLE) % CYCLE;
}

/** What the light shows to a driver with heading `yaw` at server time `t`, seconds. */
export function colour(j: Junction, yaw: number, t: number): Colour {
  const p = phase(j, yaw, t);
  return p < GREEN ? 'green' : p < GREEN + YELLOW ? 'yellow' : 'red';
}

/**
 * The signal for people on foot walking with heading `yaw`, across the street that has red: walk, hurry (do not start
 * any more) for the last seconds, or stop.
 */
export function walk(j: Junction, yaw: number, t: number): 'walk' | 'hurry' | 'stop' {
  const p = phase(j, yaw, t);
  return p < GREEN - 8 ? 'walk' : p < GREEN ? 'hurry' : 'stop';
}
