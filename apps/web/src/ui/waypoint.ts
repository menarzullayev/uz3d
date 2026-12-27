// The player's own mark on the map: the way to it is looked up again as the car moves, and it goes once reached.
import { streetsOf } from '@uz3d/core/rules/roads';

/** Close enough to a tapped mark to take it away, metres. A sight uses its own reach. */
export const ARRIVED = 30;
/** Seconds between two looks at the way. */
const AGAIN = 2;

export type Spot = readonly [x: number, z: number];

export function createWaypoint(
  streets: readonly { p: number[]; width: number }[],
  show: (target?: Spot, route?: readonly number[]) => void,
) {
  let graph: ReturnType<typeof streetsOf> | undefined;
  let target: Spot | undefined;
  let route: readonly number[] = [];
  let near = ARRIVED;
  let waited = 0;
  const draw = (x: number, z: number) => {
    route = [];
    if (!target) return show();
    // shortcut: built from the streets the client holds, one-way streets not told apart; ask the server for the way
    // when the city comes in tiles
    graph ??= streetsOf(streets.filter((s) => s.width >= 5).map((s) => ({ line: s.p })));
    const line = graph.way([x, z], [target[0], target[1]])?.line;
    route = line ?? [];
    show(target, line);
  };
  const set = (next: Spot | undefined, x: number, z: number, reach = ARRIVED) => {
    target = next;
    near = reach;
    waited = 0;
    draw(x, z);
  };
  return {
    get target() {
      return target;
    },
    /** The way to the mark as last looked up: x, z, x, z, ... */
    get route() {
      return route;
    },
    set,
    move(dt: number, x: number, z: number) {
      if (!target) return;
      if (Math.hypot(target[0] - x, target[1] - z) < near) return set(undefined, x, z);
      waited += dt;
      if (waited < AGAIN) return;
      waited = 0;
      draw(x, z);
    },
  };
}

export type Waypoint = ReturnType<typeof createWaypoint>;
