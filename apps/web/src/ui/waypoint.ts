// The player's own mark on the map: the way to it is looked up again as the car moves, and it goes once reached.
import { streetsOf } from '@uz3d/core/rules/roads';

/** Close enough to a tapped mark to take it away, metres. A sight uses its own reach. */
export const ARRIVED = 30;
/** A tapped mark this near a road's end goes there; farther off it stays where it was tapped. */
const BESIDE = 100;
/** Seconds between two looks at the way. */
const AGAIN = 2;

export type Spot = readonly [x: number, z: number];

export function createWaypoint(
  /** Asked each time: the whole city's main roads arrive after the game has started. */
  streets: () => readonly { p: number[]; width: number }[],
  show: (target?: Spot, route?: readonly number[]) => void,
  /** The player has asked for a way, and the mark stands. */
  asked?: () => void,
) {
  let graph: ReturnType<typeof streetsOf> | undefined;
  let from: ReturnType<typeof streets> | undefined;
  let target: Spot | undefined;
  let route: readonly number[] = [];
  let near = ARRIVED;
  let waited = 0;
  const look = (x: number, z: number) => {
    route = [];
    if (!target) return;
    // shortcut: one-way streets are not told apart, and in the tile city the way keeps to main roads; ask the server
    // for the way when it must obey signs
    if (from !== streets()) {
      from = streets();
      graph = streetsOf(from.filter((s) => s.width >= 5).map((s) => ({ line: s.p })));
    }
    route = graph!.way([x, z], [target[0], target[1]])?.line ?? [];
  };
  const draw = () => show(target, route.length ? route : undefined);
  const reached = (x: number, z: number) => !!target && Math.hypot(target[0] - x, target[1] - z) < near;
  /** `reach` is a sight's own; without it the mark was tapped. False when no mark is left standing. */
  const set = (next: Spot | undefined, x: number, z: number, reach?: number) => {
    target = next;
    near = reach ?? ARRIVED;
    waited = 0;
    look(x, z);
    // a tap inside a block or a park cannot be driven to: the mark goes where its road ends
    if (reach === undefined && route.length) {
      const end: Spot = [route[route.length - 2], route[route.length - 1]];
      if (Math.hypot(end[0] - target![0], end[1] - target![1]) < BESIDE) target = end;
    }
    if (reached(x, z)) {
      target = undefined;
      route = [];
    }
    draw();
    if (target) asked?.();
    return target !== undefined;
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
      if (reached(x, z)) return void set(undefined, x, z);
      waited += dt;
      if (waited < AGAIN) return;
      waited = 0;
      look(x, z);
      draw();
    },
  };
}

export type Waypoint = ReturnType<typeof createWaypoint>;
