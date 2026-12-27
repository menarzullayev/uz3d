// Riding the buses (CAR-10): who may get on, how the rider is carried, and where they are let down.
import { Flag, type SlowFromClient, type SlowFromServer } from '@uz3d/core';
import { VEHICLES, type VehicleKey, type VehicleSpec } from '@uz3d/core/physics/vehicles';
import type { GameCtx, Player } from '../feature.ts';
import type { Body, Place } from '../world.ts';

const SEATS = 40,
  /** From a door, m: the client sees the bus a moment late. */
  REACH = 4,
  /** Farther above or below than this the bus is on another deck. */
  DECK = 3,
  /** Going nowhere with its doors shut for so long, ms: nobody is kept on such a bus. */
  LOCKED = 180_000,
  /** A bus that gets so far, m, in a minute is making its way. */
  WAY = 50,
  MINUTE = 60_000,
  /** How far out from the side of a bus one stands, m: past the kerb. */
  BESIDE = 1.5;

const BOTH = Flag.Left | Flag.Right;
/** Both indicators: a bus of the traffic standing with its doors open. */
const open = (bus: Body) => (bus.flags & BOTH) === BOTH;

interface Ride {
  bus: Body;
  held: NonNullable<Body['held']>;
  /** When the doors last stood open, or the bus last made its way, ms. */
  since: number;
  /** When the doors last stood open, ms. */
  opened: number;
  /** Where the bus was, and when: whether it makes way is told from there. */
  mark: { x: number; z: number; at: number };
  /** Asked to get off at the next stop. */
  off: boolean;
}

export function createRides(
  ctx: GameCtx,
  ground: (bus: Body) => number,
  /** x, z of the pavement beside the bus's front door, where the traffic knows one. */
  kerb: (bus: Body) => [x: number, z: number] | undefined = () => undefined,
) {
  const rides = new Map<Player, Ride>(),
    /** Answers a slow reader did not get yet: a rider who never hears of being let down would think to ride on. */
    owed = new Map<Player, SlowFromServer>();
  const say = (p: Player, m: SlowFromServer) => {
    if (ctx.say(p.body.id, m)) owed.delete(p);
    else owed.set(p, m);
  };
  const answer = (p: Player, code?: string) =>
    say(p, { type: 'ride', bus: rides.get(p)?.bus.id ?? null, ...(code && { code }) });

  /** The places beside the doors of a bus, on its kerb side (its right), on the ground; the front door first. */
  function doors(bus: Body) {
    const spec = VEHICLES[bus.look.model.slice(4) as VehicleKey] as VehicleSpec;
    const [hx, hz] = [Math.sin(bus.yaw), Math.cos(bus.yaw)],
      side = spec.size[1] / 2 + BESIDE,
      y = ground(bus);
    return (spec.doors ?? [[0, 0]]).map(([from, to]): Place => {
      const z = (from + to) / 2;
      return { x: bus.x + hx * z - hz * side, y, z: bus.z + hz * z + hx * side, yaw: bus.yaw };
    });
  }
  const pose = ({ x, y, z, yaw }: Body): Place => ({ x, y, z, yaw });
  /** Where a rider is put down: on the pavement, not on the road beside the door. */
  function letDown(bus: Body): Place {
    const door = doors(bus)[0],
      at = kerb(bus);
    return at ? { ...door, x: at[0], z: at[1] } : door;
  }

  function down(p: Player, { held }: Ride) {
    rides.delete(p);
    // Somebody else may have let go of them already, and moved them: then they stay where they are.
    if (p.body.held === held) ctx.world.release(p.body);
    const { x, y, z, yaw } = p.body;
    say(p, { type: 'ride', bus: null, at: [x, y, z, yaw] });
  }

  function refusal(p: Player, bus: Body | undefined) {
    const b = p.body;
    if (rides.has(p)) return 'riding';
    if (!b.car) return 'in-car';
    if (bus?.look.kind !== 'traffic' || !bus.look.model.startsWith('bus-')) return 'not-a-bus';
    if (!open(bus)) return 'doors-closed';
    const near = doors(bus).some((d) => Math.hypot(d.x - b.x, d.z - b.z) <= REACH && Math.abs(d.y - b.y) <= DECK);
    if (!near) return 'too-far';
    let aboard = 0;
    for (const ride of rides.values()) if (ride.bus === bus) aboard++;
    if (aboard >= SEATS) return 'full';
    return undefined;
  }

  return {
    message(p: Player, m: SlowFromClient) {
      if (m.type !== 'ride') return false;
      const ride = rides.get(p);
      if (m.bus === null) {
        if (!ride) answer(p);
        else if (open(ride.bus)) down(p, ride);
        else {
          ride.off = true;
          answer(p, 'next-stop');
        }
        return true;
      }
      const bus = ctx.world.bodies.get(m.bus),
        why = refusal(p, bus);
      if (!why) {
        const held = { off: letDown(bus!), stop: pose(bus!) };
        p.body.held = held;
        const now = ctx.now();
        rides.set(p, { bus: bus!, held, since: now, opened: now, mark: { x: bus!.x, z: bus!.z, at: now }, off: false });
      }
      answer(p, why);
      return true;
    },

    /** Carries the riders along; lets down who asked, and everybody whose bus is gone or does not open any more. */
    tick() {
      for (const [p, m] of owed) say(p, m);
      const now = ctx.now();
      for (const [p, ride] of rides) {
        const { bus, held } = ride,
          // A new body may have the number of the one that is gone.
          gone = ctx.world.bodies.get(bus.id) !== bus;
        // Where one is let down goes along with the bus: whoever is put off between stops is put off there.
        if (!gone && (open(bus) || kerb(bus))) held.off = letDown(bus);
        const made = Math.hypot(bus.x - ride.mark.x, bus.z - ride.mark.z) >= WAY;
        if (!gone && (made || now - ride.mark.at >= MINUTE)) ride.mark = { x: bus.x, z: bus.z, at: now };
        if (!gone && made) ride.since = now;
        if (!gone && open(bus)) {
          held.stop = pose(bus);
          ride.since = ride.opened = now;
        }
        if (p.body.held !== held || gone || (ride.off && open(bus)) || now - ride.since > LOCKED) down(p, ride);
        else {
          const { x, z, yaw, speed } = bus;
          Object.assign(p.body, { x, y: ground(bus), z, yaw, speed, flags: Flag.OnFoot });
        }
      }
    },

    /** The buses that should pull in: somebody has asked to get off, and no door has opened for a minute. */
    waiting() {
      const now = ctx.now();
      return [...rides.values()].filter((r) => r.off && now - r.opened >= MINUTE).map((r) => r.bus);
    },

    leave(p: Player) {
      rides.delete(p);
      owed.delete(p);
    },
  };
}
