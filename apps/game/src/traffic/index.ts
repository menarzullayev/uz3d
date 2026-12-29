/**
 * Traffic on the server: one body in the world for every car. It needs the road graph of the city (GAME_ROADS, the
 * roads.json of pipeline/city); without one the city has no traffic. GAME_TRAFFIC is the number of cars. The buses
 * drive the real routes of transit.json (GAME_TRANSIT, by default the city's own beside those roads). The cars are
 * driven in a thread of their own (worker.ts); the server is a step behind it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Flag, type Registry } from '@uz3d/core';
import { rideOf } from '@uz3d/core/physics';
import { paintFor, STREET_PAINTS } from '@uz3d/core/physics/paints';
import { LIFT } from '@uz3d/core/physics/terrain';
import type { VehicleKey } from '@uz3d/core/physics/vehicles';
import type { GameCtx, GameFeature, Player } from '../feature.ts';
import type { Body } from '../world.ts';
import { createRides } from './ride.ts';
import { type Model, type Obstacle, WIDTH } from './traffic.ts';
import type { Offence } from './watch.ts';
import type { Ask } from './worker.ts';

/** About how far above the road the players report their cars. */
const RIDE = 0.6;
/** How far a traffic car's body is above the road line: the drawn road lies LIFT above it. */
export const rideHeight = (code: string) => LIFT + rideOf(code.slice(4) as VehicleKey);
/** Somebody on foot takes this much of the road. */
const PERSON = 0.6;
/** The length of a player who is not in a car of the fleet, m. */
const RIDER = 4.5;
/** No new traffic within this of a player in a race, m. */
const RACE_CALM = 200;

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

/** A thread that says nothing for this long is taken to hang; reading the roads is given longer. s */
/** Losses farther apart than this, ms, do not add up. */
const PEACE = 3600_000;
const SILENT = 2,
  READING = 60;

export function trafficFeature(
  file: string | undefined,
  count: number,
  code = new URL('./worker.ts', import.meta.url),
): GameFeature {
  const players = new Set<Body>();
  /** Who is told of the offences of the players, by body id (CAR-12). */
  const seated = new Map<number, Player>(),
    told: ((v: Offence, p: Player) => void)[] = [];
  function report(offences: Offence[]) {
    for (const v of offences) {
      const p = seated.get(v.id);
      for (const f of p ? told : []) {
        try {
          f(v, p!);
        } catch (e) {
          console.error('a listener to offences has failed:', e);
        }
      }
    }
  }
  const shown: ({ body: Body; life: number } | undefined)[] = [];
  /** Where every player was when the traffic was last asked for a step. */
  const places = new WeakMap<Body, [x: number, z: number]>();
  let ctx: GameCtx;
  /** The newly come who are given a quiet city around them, by body id. */
  const calms = new Map<number, { radius: number; until: number; fresh: boolean; way?: readonly string[] }>();
  let rides: ReturnType<typeof createRides>;
  /** The pavement beside each bus, as the traffic last found it. */
  const kerbs = new WeakMap<Body, [x: number, z: number]>();
  /** The traffic's thread, also while it is still reading the roads; undefined once stopped. */
  let worker: Worker | undefined;
  let ready = false,
    restarts = 0,
    lost = false,
    /** When the last thread was lost, ms: losses months apart are not one failing traffic. */
    lostAt = 0,
    /** A thread was lost since the last tick: said once, so that /health counts it. */
    replaced = false,
    /** For how long the thread has owed an answer. */
    waited = 0;
  let models: Model[];
  let sizes: Map<string, Model>;
  /** The traffic's last answer, not shown yet. */
  let answer: Float64Array | undefined;
  /** The time the traffic has not been told of yet, and whether it is still at work. */
  let due = 0,
    busy = false;

  /** Makes the bodies of the world what the answer says. */
  function show(cars: Float64Array) {
    for (let i = 0, k = 0; i < count; i++) {
      const on = k < cars.length && cars[k] === i;
      const [, life, m, x, road, z, yaw, speed, braking, turn, doors, kx, kz, wedding] = cars.subarray(
        k,
        on ? k + WIDTH : k,
      );
      let s = shown[i];
      // A car that started somewhere else is another car for whoever sees it.
      if (s && (!on || s.life !== life)) {
        ctx.world.remove(s.body.id);
        s = shown[i] = undefined;
      }
      if (!on) continue;
      k += WIDTH;
      const model = models[m].code,
        y = road + rideHeight(model);
      if (!s) {
        // A car of the wedding motorcade is white, and named for whoever draws its ribbons.
        const body = ctx.world.add(x, y, z, ctx.now(), {
          name: wedding ? 'toy' : '',
          kind: 'traffic',
          model,
          paint: wedding ? STREET_PAINTS[0] : paintFor(i * 1009 + life),
        });
        s = shown[i] = { body, life };
      }
      Object.assign(s.body, { x, y, z, yaw, speed });
      if (!Number.isNaN(kx)) kerbs.set(s.body, [kx, kz]);
      // Both indicators: a bus standing at a stop with its doors open.
      const lamps = doors ? Flag.Left | Flag.Right : turn < 0 ? Flag.Left : turn > 0 ? Flag.Right : 0;
      s.body.flags = (braking ? Flag.Brake : 0) | (wedding === 2 ? Flag.Horn : 0) | lamps;
    }
  }

  const where = (): Ask['players'] => [...players].map((b) => [b.x, b.z]);

  /** What else is in the city, and where players have been put down. */
  function ask(dt: number): Ask {
    const others: Obstacle[] = [];
    for (const b of ctx.world.bodies.values()) {
      // Riders are inside a bus: it must not brake for them.
      if (b.look.kind === 'traffic' || b.held) continue;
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
    const put: Ask['put'] = [];
    for (const b of players) {
      const last = places.get(b);
      // Joined, or moved farther than a car gets even after the line stalled for a moment: put down there.
      if (!last || Math.hypot(b.x - last[0], b.z - last[1]) > 40)
        put.push([b.x, b.z, sizes.get(b.look.model)?.length ?? RIDER]);
      places.set(b, [b.x, b.z]);
    }
    const drivers: Ask['drivers'] = [];
    for (const b of players)
      if (b.look.kind === 'player' && !(b.flags & Flag.OnFoot)) drivers.push([b.id, b.x, b.z, b.yaw, b.y - RIDE]);
    const halt = rides.waiting().map((bus) => shown.findIndex((s) => s?.body === bus));
    const calm: Ask['calm'] = [];
    for (const [id, quiet] of calms) {
      const b = seated.get(id)?.body;
      if (!b || ctx.now() >= quiet.until) {
        calms.delete(id);
        continue;
      }
      // Put somewhere else since: what stands there is new to them too.
      const fresh = quiet.fresh || put.some(([x, z]) => x === b.x && z === b.z);
      quiet.fresh = false;
      calm.push([b.x, b.z, b.yaw, quiet.radius, fresh, quiet.way]);
    }
    // A race wants road: no new traffic near a racer, and what they have left behind goes.
    const race = ctx.find('race');
    for (const p of seated.values())
      if (race?.racing(p.account)) calm.push([p.body.x, p.body.z, p.body.yaw, RACE_CALM, false, undefined]);
    return { dt, time: ctx.now() / 1000, players: where(), put, calm, others, drivers, halt };
  }

  /** Starts the traffic's thread; resolves when it has read the roads. */
  function run() {
    // Who is here already goes with it: the first cars are put into the city before the first step is asked for.
    // <assets>/build/city/roads.json lies beside <assets>/city/transit.json.
    const transit = process.env.GAME_TRANSIT ?? (file && path.resolve(file, '../../../city/transit.json'));
    const thread = new Worker(code, { workerData: { file, transit, count, models, players: where() } });
    worker = thread;
    ready = busy = false;
    waited = 0;
    return new Promise<void>((done, failed) => {
      thread.on('message', (cars: Float64Array | Offence[] | null) => {
        if (Array.isArray(cars)) report(cars);
        else if (cars) {
          answer = cars;
          busy = false;
        } else {
          ready = true;
          done();
        }
      });
      thread.on('error', (e) => {
        console.error('the traffic has failed:', e);
        failed(e);
      });
      thread.on('exit', () => {
        failed(new Error('the traffic ended'));
        if (worker !== thread || !ready) return; // stopped on purpose, or never got going
        // Its cars would stand in the city for ever: they go, and the traffic starts again, but not for ever.
        answer = undefined;
        show(new Float64Array());
        ready = false;
        waited = 0;
        replaced = true;
        if (ctx.now() - lostAt > PEACE) restarts = 0;
        lostAt = ctx.now();
        if (restarts++ < 3)
          run().catch(() => {
            lost = true;
          });
        else lost = true;
      });
    });
  }

  return {
    name: 'traffic',
    start(c) {
      ctx = c;
      rides = createRides(
        c,
        (bus) => bus.y - rideHeight(bus.look.model),
        (bus) => kerbs.get(bus),
      );
      if (!file) return;
      models = fleet();
      sizes = new Map(models.map((m) => [m.code, m]));
      // A quiet city around a newly come player; the type is declared by who asks (play).
      type Calming = { around(id: number, radius: number, ms: number, way?: readonly string[]): void };
      (c as unknown as Registry<{ calm: Calming }>).provide('calm', {
        around: (id, radius, ms, way) =>
          void calms.set(id, { radius: Math.min(radius, 200), until: c.now() + ms, fresh: true, way }),
      });
      // The type is declared by who listens (play); said here so that this stands without it.
      (c as unknown as Registry<{ violations: { on(f: (v: Offence, p: Player) => void): void } }>).provide(
        'violations',
        { on: (f) => void told.push(f) },
      );
      return run(); // a road file that cannot be read leaves the feature out, as any failed start
    },
    join: (p) => {
      players.add(p.body);
      seated.set(p.body.id, p);
    },
    message: (p, m) => rides.message(p, m),
    leave: (p) => {
      rides.leave(p);
      players.delete(p.body);
      seated.delete(p.body.id);
    },
    tick(dt) {
      // Before anything that may give up: a rider whose bus is gone with the traffic is let down all the same.
      rides.tick();
      if (lost) throw new Error('the traffic is gone'); // counted in /health
      if (replaced) {
        replaced = false;
        throw new Error('the traffic thread was lost and is started again');
      }
      if (!players.size) return; // nobody to see it
      // A thread that hangs does not end by itself, and every car would stand for ever.
      if ((!ready || busy) && (waited += dt) > (ready ? SILENT : READING)) {
        console.error(`the traffic has not answered for ${waited.toFixed(1)} s: its thread is ended`);
        waited = 0;
        void worker?.terminate();
      }
      if (!ready) return;
      if (answer) show(answer);
      answer = undefined;
      due += dt;
      if (busy) return; // still at work: the time is kept for the next step
      // A step longer than this would jump cars past what they should stop for.
      worker?.postMessage(ask(Math.min(due, 0.1)));
      due = 0;
      waited = 0;
      busy = true;
    },
    async stop() {
      const thread = worker;
      worker = undefined;
      ready = false;
      await thread?.terminate();
    },
  };
}

export default trafficFeature(process.env.GAME_ROADS, Number(process.env.GAME_TRAFFIC ?? 500));
