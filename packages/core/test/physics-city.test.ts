// A scripted drive through the real city: Amir Temur square to Chorsu, over a bridge on the way. Needs the city tiles
// of pipeline/city in the asset folder; without them it is skipped and says so.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { toWorld } from '../src/geo.ts';
import { bilinear } from '../src/physics/terrain.ts';
import { drivingPhysics, type PhysicsTile } from '../src/physics.ts';
import { type CityIndex, cityIndex, cityManifest, indexPath, logicPath, TILE, tileKey } from '../src/tile.ts';

// A plain script without types: imported by its address.
const { assetsDir } = await import(new URL('../../../tools/home.mjs', import.meta.url).href);
const root: string = assetsDir();
const file = path.join(root, 'city', 'manifest.json');
function cityOnDisk(): CityIndex | undefined {
  if (!fs.existsSync(file)) return;
  const manifest = cityManifest.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  const index = manifest.format === 2 ? fs.readFileSync(path.join(root, indexPath(manifest.version))) : undefined;
  return cityIndex(manifest, index);
}
const listed = cityOnDisk();
const read = (ix: number, iz: number): PhysicsTile | undefined => {
  const t = { level: 0, ix, iz };
  if (!listed?.logic(t)) return;
  return JSON.parse(fs.readFileSync(path.join(root, logicPath(t, listed.version)), 'utf8'));
};

interface Step {
  to: string;
  /** x, y, z of every point, in the direction of travel. */
  line: [number, number, number][];
  length: number;
  /** How far above the ground its highest point is. */
  rise: number;
}
/** The drivable streets between two places, from the logic tiles. */
function graph(from: { x: number; z: number }, to: { x: number; z: number }) {
  const next = new Map<string, Step[]>(),
    seen = new Set<string>();
  const range = (a: number, b: number) => [
    Math.floor((Math.min(a, b) - 600) / TILE),
    Math.floor((Math.max(a, b) + 600) / TILE),
  ];
  const [x0, x1] = range(from.x, to.x),
    [z0, z1] = range(from.z, to.z);
  for (let ix = x0; ix <= x1; ix++)
    for (let iz = z0; iz <= z1; iz++) {
      const tile = read(ix, iz);
      for (const r of tile?.roads ?? []) {
        if (seen.has(r.id) || (!r.lanes[0] && !r.lanes[1]) || r.kind === 'service' || r.kind === 'living_street')
          continue;
        seen.add(r.id);
        const line = r.y.map(
          (y, i) => [r.line[2 * i] + ix * TILE, y, r.line[2 * i + 1] + iz * TILE] as Step['line'][number],
        );
        const length = line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - line[i][0], p[2] - line[i][2]), 0),
          rise = Math.max(...r.y.map((y, i) => y - bilinear(tile!.heights, r.line[2 * i], r.line[2 * i + 1])));
        const add = (a: string, b: string, l: Step['line']) => {
          if (!next.has(a)) next.set(a, []);
          next.get(a)!.push({ to: b, line: l, length, rise });
        };
        if (r.lanes[0]) add(r.nodes[0], r.nodes[1], line);
        if (r.lanes[1]) add(r.nodes[1], r.nodes[0], line.toReversed());
      }
    }
  return next;
}
/** Shortest way from a node, to every node it reaches. */
function paths(next: Map<string, Step[]>, start: string) {
  const far = new Map([[start, 0]]),
    by = new Map<string, [string, Step]>(),
    queue: [number, string][] = [[0, start]];
  while (queue.length) {
    queue.sort((a, b) => b[0] - a[0]);
    const [d, node] = queue.pop()!;
    if (d > far.get(node)!) continue;
    for (const step of next.get(node) ?? []) {
      const total = d + step.length;
      if (total >= (far.get(step.to) ?? Number.POSITIVE_INFINITY)) continue;
      far.set(step.to, total);
      by.set(step.to, [node, step]);
      queue.push([total, step.to]);
    }
  }
  const way = (end: string) => {
    const out: Step[] = [];
    for (let n = end; n !== start; n = by.get(n)![0]) out.unshift(by.get(n)![1]);
    return out;
  };
  return { far, way };
}
const nearest = (next: Map<string, Step[]>, p: { x: number; z: number }, among: Map<string, number>) => {
  let best = '',
    d = Number.POSITIVE_INFINITY;
  for (const [node, steps] of next) {
    const [x, , z] = steps[0].line[0],
      h = Math.hypot(x - p.x, z - p.z);
    if (h < d && among.has(node)) [best, d] = [node, h];
  }
  return best;
};

test('from Amir Temur square to Chorsu over a bridge, on the real ground', {
  skip: !listed && 'no city tiles',
  timeout: 900_000,
}, async () => {
  const square = toWorld(69.2797, 41.3111),
    bazaar = toWorld(69.2355, 41.3264);
  const next = graph(square, bazaar);
  const all = new Map([...next.keys()].map((n) => [n, 0]));
  const start = nearest(next, square, all),
    first = paths(next, start),
    end = nearest(next, bazaar, first.far);
  // The bridge that adds least to the way.
  let bridge: [string, Step] | undefined,
    best = Number.POSITIVE_INFINITY;
  for (const [node, steps] of next)
    for (const s of steps) {
      if (s.rise < 3 || !first.far.has(node)) continue;
      const [x, , z] = s.line[0],
        cost = first.far.get(node)! + Math.hypot(x - bazaar.x, z - bazaar.z);
      if (cost < best && paths(next, s.to).far.has(end)) [bridge, best] = [[node, s], cost];
    }
  assert.ok(bridge, 'no bridge on the way');
  const route = [...first.way(bridge[0]), bridge[1], ...paths(next, bridge[1].to).way(end)];
  const line = route.flatMap((s, i) => (i ? s.line.slice(1) : s.line));
  const along = [0];
  for (let i = 1; i < line.length; i++)
    along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]));
  const total = along.at(-1)!;
  const at = (d: number) => {
    let i = 1;
    while (i < line.length - 1 && along[i] < d) i++;
    const t = Math.min(1, Math.max(0, (d - along[i - 1]) / (along[i] - along[i - 1] || 1)));
    const [a, b] = [line[i - 1], line[i]];
    return {
      x: a[0] + (b[0] - a[0]) * t,
      y: a[1] + (b[1] - a[1]) * t,
      z: a[2] + (b[2] - a[2]) * t,
      yaw: Math.atan2(b[0] - a[0], b[2] - a[2]),
    };
  };

  const begin = at(2);
  const physics = await drivingPhysics(
    {
      world: { outlines: [], trunks: [] },
      terrain: true,
      start: { x: begin.x, z: begin.z, yaw: begin.yaw },
      ramp: { x: 1e5, z: 1e5, yaw: 0, w: 5, l: 9, h: 1.5 },
      props: [],
      traffic: new Float32Array(),
      trafficCount: 0,
    },
    'cobalt',
  );
  const held = new Map<string, [number, number]>();
  const follow = (x: number, z: number) => {
    const ix = Math.floor(x / TILE),
      iz = Math.floor(z / TILE);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const key = `${ix + dx}_${iz + dz}`;
        if (held.has(key)) continue;
        const tile = read(ix + dx, iz + dz);
        if (!tile) continue;
        physics.add(key, (ix + dx) * TILE, (iz + dz) * TILE, tile);
        held.set(key, [ix + dx, iz + dz]);
      }
    for (const [key, [hx, hz]] of held)
      if (Math.max(Math.abs(hx - ix), Math.abs(hz - iz)) > 2) {
        physics.remove(key);
        held.delete(key);
      }
  };

  const DT = 1 / 120;
  let done = 2,
    time = 0,
    slow = 0,
    highest = 0,
    deck = '',
    deepest = 0,
    steer = 0,
    gas = 0,
    brake = 0;
  follow(begin.x, begin.z);
  while (done < total - 8 && time < 1500) {
    const [x, y, z] = physics.pose().p,
      { q, speed } = physics.pose();
    if (Math.round(time / DT) % 12 === 0) {
      follow(x, z);
      // Where on the route the car is: only forward, and not far ahead.
      let near = Number.POSITIVE_INFINITY;
      for (let d = done; d < Math.min(total, done + 30); d += 1) {
        const p = at(d),
          h = Math.hypot(p.x - x, p.z - z);
        if (h < near) [near, done] = [h, d];
      }
      const aim = at(done + 5 + Math.abs(speed) * 0.4),
        heading = Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] ** 2 + q[1] ** 2)),
        turn = Math.atan2(aim.x - x, aim.z - z) - heading;
      steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(turn), Math.cos(turn)) * 2));
      let bend = 0;
      for (let d = done; d < done + 8 + speed * 2.5; d += 4) {
        const t = at(d).yaw - at(done).yaw;
        bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(t), Math.cos(t))));
      }
      const want = bend > 0.9 ? 3.5 : bend > 0.35 ? 7 : 14;
      gas = speed < want ? 0.7 : 0;
      brake = speed > want + 2 ? 0.8 : 0;
      const road = y - physics.ride,
        under = physics.ground(x, z);
      if (under) {
        if (road - under.y > highest)
          [highest, deck] = [
            road - under.y,
            `?place=${x.toFixed(0)},${road.toFixed(1)},${z.toFixed(0)},${at(done).yaw.toFixed(2)}`,
          ];
        deepest = Math.min(deepest, road - under.y);
        // Under the ground only where the road itself is.
        assert.ok(
          road > under.y - 1 || road > at(done).y - 1,
          `fell through at ${x.toFixed(0)}, ${z.toFixed(0)}: ${(road - under.y).toFixed(1)} m`,
        );
      }
      slow = speed < 0.7 && time > 5 ? slow + 12 * DT : 0;
      assert.ok(
        slow < 5,
        `stopped at ${x.toFixed(0)}, ${z.toFixed(0)} after ${done.toFixed(0)} of ${total.toFixed(0)} m, ${near.toFixed(1)} m off the line`,
      );
    }
    physics.step(DT, { gas, brake, steer, hand: false });
    time += DT;
  }
  console.log(
    `drove ${done.toFixed(0)} of ${total.toFixed(0)} m in ${time.toFixed(0)} s, up to ${highest.toFixed(1)} m above and ${(-deepest).toFixed(1)} m below the ground; highest at ${deck}`,
  );
  assert.ok(done >= total - 8, `only ${done.toFixed(0)} of ${total.toFixed(0)} m`);
  assert.ok(highest > 3, `no bridge was crossed: highest ${highest.toFixed(1)} m`);
});
