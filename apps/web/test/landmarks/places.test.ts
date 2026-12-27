// A place must be walkable with the game's own walker: from the spot inside the door, through the gates, down the
// stair and along the platform, without ever getting onto the track.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type Place, within } from '../../src/landmarks/places.ts';
import { FOOT, type Keys, type Solids, walk, walker } from '../../src/people/foot.ts';

const place: Place & {
  doors: { street: { x: number; z: number }; inside: { x: number; y: number; z: number; yaw: number } }[];
  walls: { y: number[]; outline: number[] }[];
} = JSON.parse(readFileSync(new URL('../../../../assets/places/metro-kosmonavtlar.json', import.meta.url), 'utf8'));
const door = place.doors[0].inside;
const platform = Math.min(...place.decks.filter((_, i) => i % 3 === 1));

/** As the game reads it: the highest deck in reach, out of reach without one; a wall stands between its heights. */
function solidsFrom(start: number): Solids {
  let feet = start;
  return {
    floor(x, z, y = feet) {
      feet = y;
      let best = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < place.decks.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = place.decks.slice(i, i + 9);
        const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area;
        const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
        if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
        const height = u * ay + v * by + (1 - u - v) * cy;
        if (height <= y + FOOT.step && height > best) best = height;
      }
      return best === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : best;
    },
    push(x, z, radius) {
      for (const { y, outline } of place.walls) {
        if (feet < y[0] || feet > y[1]) continue;
        for (let i = 0; i < outline.length; i += 2) {
          const [ax, az] = [outline[i], outline[i + 1]];
          const [bx, bz] = [outline[(i + 2) % outline.length], outline[(i + 3) % outline.length]];
          const [dx, dz] = [bx - ax, bz - az];
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
          const [ex, ez] = [x - ax - dx * t, z - az - dz * t];
          const away = Math.hypot(ex, ez);
          if (away < radius && away > 1e-6)
            [x, z] = [x + (ex / away) * (radius - away), z + (ez / away) * (radius - away)];
        }
      }
      return [x, z];
    },
  };
}

// The hall's frame (x along the platform, z across), as the maker lays it out.
const turn = (-21.8 * Math.PI) / 180;
const world = (u: number, v: number): [number, number] => [
  -1254.5 + Math.cos(turn) * u + Math.sin(turn) * v,
  681.6 - Math.sin(turn) * u + Math.cos(turn) * v,
];

const keys: Keys = { forward: true, back: false, left: false, right: false, run: false, jump: false };
/** Walks towards a spot and returns how far from it one was stopped. */
function go(w: ReturnType<typeof walker>, solids: Solids, [x, z]: [number, number], seconds = 90) {
  for (let t = 0; t < seconds && Math.hypot(x - w.x, z - w.z) > 0.25; t += 0.1) {
    w.look = w.yaw = Math.atan2(x - w.x, z - w.z);
    walk(w, keys, solids, 0.1);
  }
  return Math.hypot(x - w.x, z - w.z);
}
/** Where a walker who starts at one spot on the platform ends up after heading for another. */
function stopped(from: [number, number], to: [number, number]): [number, number] {
  const w = walker(...[from[0], platform, from[1]], 0);
  w.grounded = true;
  go(w, solidsFrom(platform), to, 15);
  const [dx, dz] = [w.x + 1254.5, w.z - 681.6];
  return [Math.cos(turn) * dx - Math.sin(turn) * dz, Math.sin(turn) * dx + Math.cos(turn) * dz];
}

test('from the door to the far end of the platform', () => {
  const solids = solidsFrom(door.y);
  const w = walker(door.x, door.y, door.z, door.yaw);
  w.grounded = true;
  assert.ok(Math.abs(solids.floor(door.x, door.z, door.y) - door.y) < 1e-6, 'the spot inside stands on a floor');
  const route = [world(-53.25, 14), world(-53.25, 8), world(-53.25, 0), world(-51, 0), world(-42, 0), world(46, 1)];
  for (const [i, spot] of route.entries()) assert.ok(go(w, solids, spot) <= 0.25, `waypoint ${i} was not reached`);
  assert.ok(Math.abs(w.y - platform) < 0.05, `on the platform, not at ${w.y}`);
});

test('neither platform edge, the stair side nor a column can be walked through', () => {
  for (const side of [-1, 1]) {
    const [, v] = stopped(world(46, 0), world(46, side * 9));
    assert.ok(v * side > 4 && v * side < 4.8, `the edge stops the walker, at ${v}`);
  }
  const [, beside] = stopped(world(-47, 4.2), world(-47, 0));
  assert.ok(beside > 3.2, `the balustrade stops the walker, at ${beside}`);
  const [u] = stopped(world(-6, 3.4), world(0, 3.4));
  assert.ok(u < -3.4, `the column stops the walker, at ${u}`);
});

test('the inside is drawn from under the street only', () => {
  const eye = { x: door.x, y: door.y + 2, z: door.z };
  assert.equal(within(place, eye), true);
  assert.equal(within(place, { ...eye, y: place.ground + 2 }), false);
  assert.equal(within(place, { ...eye, x: eye.x + 500 }), false);
});
