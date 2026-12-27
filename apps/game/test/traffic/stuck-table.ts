// Where the traffic takes vehicles away as stuck, and why: run it before and after a change and compare.
//   node apps/game/test/traffic/stuck-table.ts [minutes]
// Reads the built city (UZ3D_ASSETS, or beside the repository). Takes some minutes.
import { readFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain JavaScript helper shared with the command line tools
import { assetsDir } from '../../../../tools/home.mjs';
import { graphOf } from '../../src/traffic/graph.ts';
import { fleet } from '../../src/traffic/index.ts';
import { Roads } from '../../src/traffic/roads.ts';
import { realLines, type Transit } from '../../src/traffic/routes.ts';
import { type Car, Traffic } from '../../src/traffic/traffic.ts';

const assets = assetsDir() as string;
const graph = graphOf(path.join(assets, 'build/city/roads.json'));
const roads = new Roads(graph.roads, graph.turns, graph.signals);
const transit = JSON.parse(readFileSync(path.join(assets, 'city/transit.json'), 'utf8')) as Transit;
const { lines } = realLines(roads, transit);
const seconds = 60 * Number(process.argv[2] ?? 15);

type Zone = Car['zones'][number];
type Grid = { hit(x: number, y: number, z: number, radius: number, self: Car): Car | undefined };
/** What the class keeps to itself and this has to look at. */
interface Inside {
  bodies: Grid;
  claims: Grid;
  wants: Grid;
  spawn(car: Car): void;
  end(car: Car): number;
  stops(car: Car, light: NonNullable<Zone['light']>, room: number): boolean;
  cover(car: Car, odo: number, into: number[]): number;
}
interface Hold {
  kind: string;
  by?: Car;
  zone?: Zone;
}

/** Its next step would touch a body the look-ahead does not see: where lanes run into each other, or a tight bend. */
const TOUCH = 'body to body';

/** What keeps a car where it is now: the car it waits for, if any, and what kind of waiting that is. */
function hold(t: Traffic, c: Car): Hold {
  const i = t as unknown as Inside,
    radius = c.model.width / 2 + 0.1;
  if (c.route?.waited) return { kind: 'at a bus stop' };
  if (c.speed >= 0.3) return { kind: 'moving' };
  // A car stands 2 m short of what stops it: farther than this is not what it waits for.
  for (let d = radius; d < 6; d += 1.6) {
    const at = c.odo + d;
    for (const zone of c.zones) {
      if (zone.held || at < zone.from) continue;
      if (zone.light && i.stops(c, zone.light, zone.from - c.odo)) return { kind: 'red light', zone };
      // What taking the junction would meet, as `take` does it.
      const wide = radius + 0.15,
        upTo = Math.min(i.end(c), zone.to + c.model.length + 2);
      let full: Hold | undefined, crossed: Hold | undefined;
      for (let s = c.odo + wide; s < upTo + 1 && !full; s += 1.6) {
        const [x, y, z] = t.point(c, s);
        const body = i.bodies.hit(x, y, z, wide, c);
        if (body) full = { kind: s > zone.to ? 'exit full' : 'stopped in the junction', by: body, zone };
        const claim = i.claims.hit(x, y, z, wide, c),
          want = i.wants.hit(x, y, z, wide, c);
        const other = claim ?? (want && want.waiting > c.waiting ? want : undefined);
        if (other) crossed ??= { kind: 'gives way', by: other, zone };
      }
      if (full ?? crossed) return (full ?? crossed) as Hold;
    }
    if (at > i.end(c)) return { kind: 'road ends' };
    const [x, y, z] = t.point(c, at);
    const other = i.bodies.hit(x, y, z, radius, c) ?? i.claims.hit(x, y, z, radius, c);
    if (other) return { kind: 'queue', by: other };
  }
  // Nothing ahead: does the body itself hit somebody as it goes on, as in a bend too tight for it?
  const body: number[] = [],
    wide = i.cover(c, c.odo + 0.2, body);
  for (let k = 0; k < body.length; k += 3) {
    const by = i.bodies.hit(body[k], body[k + 1], body[k + 2], wide, c);
    if (by) return { kind: TOUCH, by };
  }
  return { kind: 'nothing now' };
}

/** Follows who waits for whom from a stuck car: the root of it, and the junction nearest that root. */
function cause(t: Traffic, stuck: Car) {
  const cars = [stuck],
    holds = [hold(t, stuck)];
  for (;;) {
    const { by } = holds[holds.length - 1];
    if (!by?.on || !by.model || cars.includes(by)) break;
    cars.push(by);
    holds.push(hold(t, by));
  }
  const last = holds[holds.length - 1];
  const from = last.by ? cars.indexOf(last.by) : -1,
    // A root that moves holds nobody by itself: the reason is what the one behind it waits for from it.
    root = ['moving', 'nothing now'].includes(last.kind) ? (holds.at(-2)?.kind ?? last.kind) : last.kind,
    // The roads the ring stands on: two that lead to one node are two that join there.
    ways = cars.slice(from).map((c) => (c.legs.findLast((l) => l.from <= c.odo) ?? c.legs[0]).way),
    joins = ways.some((a) => ways.some((b) => a.edge !== b.edge && a.to === b.to)),
    ring = !holds.slice(from).some((h) => h.kind === TOUCH)
      ? 'ring'
      : joins
        ? 'where two roads join'
        : 'body to body ring',
    kind = from < 0 ? root : ring;
  const k = holds.findLastIndex((h) => h.zone);
  const zone = holds[k]?.zone,
    car = cars[k] ?? cars[cars.length - 1];
  const [x, , z] = t.point(car, zone ? (zone.from + zone.to) / 2 : car.odo);
  return { kind, x, z };
}

/** What a standing car has been waiting for, looked at once a second: how often each reason, and where it was last. */
type Waits = Map<string, { n: number; x: number; z: number }>;
/** What passes by itself. A car is taken away after a whole light cycle, so it has seen a green. */
const PASSING = ['red light', 'nothing now'];
/**
 * The reason that held most while it stood, not the one of the last moment. What passes by itself counts only when
 * nothing else was ever seen.
 */
function held(waits: Waits) {
  const other = [...waits].filter(([kind]) => !PASSING.includes(kind));
  const [kind, at] = (other.length ? other : [...waits]).sort((a, b) => b[1].n - a[1].n)[0];
  return { kind: PASSING.includes(kind) ? `never more than ${kind}` : kind, x: at.x, z: at.z };
}

interface Place {
  x: number;
  z: number;
  taken: number;
  buses: number;
  kinds: Map<string, number>;
}
const places: Place[] = [];
/** Who was in a square of 10 m, and the seconds cars stood there: for the time a car stands at a place. */
const squares = new Map<string, { x: number; z: number; stood: number; cars: Set<string> }>();
const all = new Map<string, number>();
const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
const spread = (map: Map<string, number>) =>
  [...map]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, n]) => `${kind} ${n}`)
    .join(', ');
let total = 0;

const runs: [name: string, players: [number, number][]][] = [
  ['TsUM', [[-784, 354]]],
  ['Chorsu', [[-3963, -1490]]],
  ['centre', [[0, 0]]],
  ['whole city, nobody there', []],
];
for (const [name, players] of runs) {
  const t = new Traffic({ roads, models: fleet(), count: 500, seed: 4, focus: () => players, lines });
  const inside = t as unknown as Inside,
    spawn = inside.spawn,
    kinds = new Map<string, number>(),
    last = new Map<Car, [number, number]>(),
    waiting = new Map<Car, { life: number; waits: Waits }>();
  let seen = 0,
    buses = 0,
    driven = 0,
    spent = 0,
    stood = 0;
  inside.spawn = (car) => {
    // The count goes up just before a stuck car is put somewhere else.
    if (t.stuck > seen) {
      seen = t.stuck;
      const seenWaiting = waiting.get(car),
        now = cause(t, car);
      const { kind, x, z } = seenWaiting?.life === car.life ? held(seenWaiting.waits) : now,
        bus = +!!car.model.bus;
      buses += bus;
      add(kinds, kind);
      if (players.length) {
        let place = places.find((p) => Math.hypot(p.x - x, p.z - z) < 35);
        if (!place) places.push((place = { x, z, taken: 0, buses: 0, kinds: new Map() }));
        place.taken++;
        place.buses += bus;
        add(place.kinds, kind);
        add(all, kind);
        total++;
      }
    }
    spawn.call(t, car);
  };
  for (let tick = 1; tick <= 15 * seconds; tick++) {
    const from = performance.now();
    t.step(1 / 15, tick / 15);
    spent += performance.now() - from;
    for (const [n, car] of t.cars.entries()) {
      if (!car.on) continue;
      if (tick % 15 === 0) {
        // Standing at a bus stop is no jam.
        const still = +(car.speed < 0.3 && !car.route?.waited);
        stood += still;
        if (players.length) {
          const [x, , z] = t.point(car, car.odo),
            [sx, sz] = [Math.round(x / 10) * 10, Math.round(z / 10) * 10];
          let square = squares.get(`${sx},${sz}`);
          if (!square) squares.set(`${sx},${sz}`, (square = { x: sx, z: sz, stood: 0, cars: new Set() }));
          square.stood += still;
          square.cars.add(`${name} ${n} ${car.life}`);
        }
      }
      const was = last.get(car);
      if (was?.[0] === car.life) driven += car.odo - was[1];
      last.set(car, [car.life, car.odo]);
      if (car.still === 0) waiting.delete(car);
      else if (tick % 15 === 0 && car.still > 2) {
        let w = waiting.get(car);
        if (w?.life !== car.life) waiting.set(car, (w = { life: car.life, waits: new Map() }));
        const { kind, x, z } = cause(t, car),
          n = w.waits.get(kind)?.n ?? 0;
        w.waits.set(kind, { n: n + 1, x, z });
      }
    }
  }
  console.log(
    `${name}: taken away ${t.stuck}, buses among them ${buses}, driven ${Math.round(driven / 1000)} km, a car stands ${Math.round(stood / (driven / 1000))} s a km, ` +
      `step ${(spent / (15 * seconds)).toFixed(2)} ms\n  ${spread(kinds)}`,
  );
}

const near = (x: number, z: number) => {
  const stop = (transit.stops as unknown as { x: number; z: number; name: string }[]).reduce((a, b) =>
    Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b,
  );
  return `${stop.name} ${Math.round(Math.hypot(stop.x - x, stop.z - z))} m`;
};
/** Mean seconds a car stands within 35 m of a place, those that pass without stopping counted too. */
const stands = (p: Place) => {
  let stood = 0;
  const cars = new Set<string>();
  for (const s of squares.values())
    if (Math.hypot(s.x - p.x, s.z - p.z) < 35) {
      stood += s.stood;
      for (const car of s.cars) cars.add(car);
    }
  return stood / (cars.size || 1);
};
places.sort((a, b) => b.taken - a.taken);
const first = places.slice(0, 20).reduce((sum, p) => sum + p.taken, 0);
console.log(`\nwith players: ${total} taken away at ${places.length} places; ${spread(all)}`);
const waits = places.slice(0, 20).map(stands);
console.log(
  `the first 20 places: ${first} (${Math.round((100 * first) / (total || 1))}% of all), ` +
    `a car stands ${(waits.reduce((a, b) => a + b, 0) / (waits.length || 1)).toFixed(1)} s at each on average\n`,
);
console.log('| # | x, z | nearest stop | taken | share | buses | stands, s | why |\n|---|---|---|---|---|---|---|---|');
for (const [n, p] of places.slice(0, 20).entries())
  console.log(
    `| ${n + 1} | ${Math.round(p.x)}, ${Math.round(p.z)} | ${near(p.x, p.z)} | ${p.taken} | ` +
      `${((100 * p.taken) / (total || 1)).toFixed(1)}% | ${p.buses} | ${waits[n].toFixed(1)} | ${spread(p.kinds)} |`,
  );
process.exit(0);
