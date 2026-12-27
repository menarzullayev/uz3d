/**
 * Traffic on the server: one body in the world for every car. It needs the road graph of the city (GAME_ROADS, the
 * roads.json of pipeline/city); without one the city has no traffic. GAME_TRAFFIC is the number of cars.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Flag } from '@uz3d/core';
import { rideOf } from '@uz3d/core/physics';
import { paintFor } from '@uz3d/core/physics/paints';
import { LIFT } from '@uz3d/core/physics/terrain';
import type { VehicleKey } from '@uz3d/core/physics/vehicles';
import type { GameCtx, GameFeature } from '../feature.ts';
import type { Body } from '../world.ts';
import { Roads } from './roads.ts';
import { type Model, type Obstacle, Traffic } from './traffic.ts';

/** About how far above the road the players report their cars. */
const RIDE = 0.6;
/** How far a traffic car's body is above the road line: the drawn road lies LIFT above it. */
export const rideHeight = (code: string) => LIFT + rideOf(code.slice(4) as VehicleKey);
/** Somebody on foot takes this much of the road. */
const PERSON = 0.6;

/** The cars the traffic is made of: the fleet of pipeline/cars, as often as each is seen in the city. */
export function fleet(): Model[] {
  const file = path.join(import.meta.dirname, '../../../../pipeline/cars/cars.json');
  const cars: Record<string, { size: number[]; share: number; bus?: boolean }> = JSON.parse(
    fs.readFileSync(file, 'utf8'),
  );
  return Object.entries(cars).map(([key, c]) => ({
    code: `${c.bus ? 'bus' : 'car'}-${key}`,
    length: c.size[0],
    width: c.size[1],
    bus: !!c.bus,
    share: c.share,
  }));
}

export function trafficFeature(file: string | undefined, count: number): GameFeature {
  const players = new Set<Body>();
  const shown: ({ body: Body; life: number } | undefined)[] = [];
  /** Where every player was at the tick before. */
  const places = new WeakMap<Body, [x: number, z: number]>();
  let ctx: GameCtx;
  let traffic: Traffic | undefined;
  let sizes: Map<string, Model>;

  return {
    name: 'traffic',
    start(c) {
      ctx = c;
      if (!file) return;
      const graph = JSON.parse(fs.readFileSync(file, 'utf8'));
      const models = fleet();
      sizes = new Map(models.map((m) => [m.code, m]));
      traffic = new Traffic({
        roads: new Roads(graph.roads, graph.turns, graph.signals),
        models,
        count,
        focus: () => [...players].map((b) => [b.x, b.z]),
      });
    },
    join: (p) => void players.add(p.body),
    leave: (p) => void players.delete(p.body),
    tick(dt) {
      if (!traffic || !players.size) return; // nobody to see it
      const others: Obstacle[] = [];
      for (const b of ctx.world.bodies.values()) {
        if (b.look.kind === 'traffic') continue;
        const car = b.look.kind !== 'walker' && !(b.flags & Flag.OnFoot) ? sizes.get(b.look.model) : undefined;
        others.push({
          x: b.x,
          y: b.y - RIDE,
          z: b.z,
          yaw: b.yaw,
          speed: b.speed,
          length: car?.length ?? PERSON,
          width: car?.width ?? PERSON,
        });
      }
      traffic.obstacles(others);
      for (const b of players) {
        const last = places.get(b);
        // Joined, or moved farther than a car gets even after the line stalled for a moment: put down there.
        if (!last || Math.hypot(b.x - last[0], b.z - last[1]) > 40) traffic.vacate(b.x, b.z);
        places.set(b, [b.x, b.z]);
      }
      traffic.step(dt, ctx.now() / 1000);
      for (let i = 0; i < traffic.cars.length; i++) {
        const car = traffic.cars[i];
        let s = shown[i];
        // A car that started somewhere else is another car for whoever sees it.
        if (s && (!car.on || s.life !== car.life)) {
          ctx.world.remove(s.body.id);
          s = shown[i] = undefined;
        }
        if (!car.on) continue;
        const { x, y, z, yaw } = traffic.pose(car);
        if (!s) {
          const body = ctx.world.add(x, y + rideHeight(car.model.code), z, ctx.now(), {
            name: '',
            kind: 'traffic',
            model: car.model.code,
            paint: paintFor(i * 1009 + car.life),
          });
          s = shown[i] = { body, life: car.life };
        }
        const turn = traffic.signal(car);
        Object.assign(s.body, { x, y: y + rideHeight(car.model.code), z, yaw, speed: car.speed });
        s.body.flags = (car.braking ? Flag.Brake : 0) | (turn < 0 ? Flag.Left : turn > 0 ? Flag.Right : 0);
      }
    },
  };
}

export default trafficFeature(process.env.GAME_ROADS, Number(process.env.GAME_TRAFFIC ?? 500));
