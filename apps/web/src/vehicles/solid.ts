// What the player's car can drive into: the painted cars of the small city when alone, the cars the server shows when
// connected. Physics reads one pool of slots: 16 numbers per car as in a matrix, and half width, height, half length.
import type { Instances } from '../world/prototype.ts';

export interface Solid {
  id: number;
  /** The car's matrix elements, wheels on the road at y = 0. */
  at: ArrayLike<number>;
  half: readonly [width: number, height: number, length: number];
  /** As the server says, m/s; backwards is below zero. */
  speed: number;
}
/** Only the cars this close can matter before the next frame, m; more than `SLOTS` never are. */
const NEAR = 30,
  SLOTS = 48,
  /** Far outside the city: an empty slot, or a painted car not to be drawn. */
  AWAY = 1e9;

export function solidCars(painted: Pick<Instances, 'count' | 'matrices'>, sizes: Float32Array) {
  const count = Math.max(painted.count, SLOTS),
    matrices = new Float32Array(count * 16),
    size = new Float32Array(count * 3),
    /** What every car drives, m/s: the painted ones stand. */
    speeds = new Float32Array(count),
    /** Which car is in every slot; the painted ones are -1, -2 and so on. */
    ids = new Float64Array(count),
    /** For the drawing while connected: the painted cars, all of them away. */
    hidden = new Float32Array(painted.count * 16),
    /** A car keeps its slot while it is near: physics moves what is in a slot, it does not jump. */
    slots = new Map<number, number>();
  for (let k = 0; k < painted.count; k++) hidden[k * 16 + 12] = AWAY;
  const empty = (k: number) => {
    matrices[k * 16 + 12] = AWAY;
  };
  for (let k = 0; k < count; k++) empty(k);
  return {
    /** Whether the slots hold the server's cars (connected) and not the painted ones. */
    live: false,
    count,
    matrices,
    size,
    speeds,
    ids,
    hidden,
    alone() {
      this.live = false;
      slots.clear();
      matrices.set(painted.matrices.subarray(0, painted.count * 16));
      size.set(sizes.subarray(0, painted.count * 3));
      speeds.fill(0);
      for (let k = 0; k < painted.count; k++) ids[k] = -1 - k;
      for (let k = painted.count; k < count; k++) empty(k);
    },
    /** `x`, `z`: where the player is. */
    connected(cars: readonly Solid[], x: number, z: number) {
      this.live = true;
      const near = cars.filter((c) => Math.hypot(c.at[12] - x, c.at[14] - z) < NEAR),
        here = new Set(near.map((c) => c.id));
      for (const id of slots.keys()) if (!here.has(id)) slots.delete(id);
      const used = new Set(slots.values());
      let free = 0;
      for (const c of near) {
        let k = slots.get(c.id);
        if (k === undefined) {
          while (used.has(free)) free++;
          if (free >= count) continue;
          slots.set(c.id, (k = free));
          used.add(k);
        }
        matrices.set(c.at, k * 16);
        size.set(c.half, k * 3);
        speeds[k] = c.speed;
        ids[k] = c.id;
      }
      for (let k = 0; k < count; k++) if (!used.has(k)) empty(k);
    },
  };
}
