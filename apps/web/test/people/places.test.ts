import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { city, FOOT, type Keys, walk, walker } from '../../src/people/foot.ts';
import { doorAt, type Place, placeAt, porchesOf, REACH, solidsOf } from '../../src/people/places.ts';

/** Two triangles for the ground between x0..x1 and z0..z1, at height a on the z0 side and b on the z1 side. */
const floor = (x0: number, x1: number, z0: number, z1: number, a: number, b = a) =>
  [x0, a, z0, x1, a, z0, x1, b, z1, x0, a, z0, x1, b, z1, x0, b, z1].slice();
/** A hall 8 m below the street with a ramp up out of it, walled at its own height only. */
const hall: Place = {
  code: 'hall',
  name: { uz: 'Zal', ru: 'Зал', en: 'Hall' },
  doors: [{ street: { x: 0, z: 0, yaw: 0 }, inside: { x: 0, y: -8, z: 0, yaw: 0 } }],
  decks: [...floor(-5, 5, -5, 5, -8), ...floor(-5, 5, 5, 25, -8, 0)],
  walls: [{ y: [-9, -6], outline: [-5, -5, 5, -5, 5, -4.8, -5, -4.8] }],
};
const ahead: Keys = { forward: true, back: false, left: false, right: false, run: true, jump: false };

/**
 * Traps: spots one can walk (or drop) to from a door but cannot walk back to any door from. Inside a place nothing but
 * its own floor and walls is solid, so a place without them can always be left. Jumps do not count.
 */
function traps(place: Place, cell = 0.25) {
  const solids = solidsOf(place, place.doors[0].inside.y);
  type Spot = [i: number, k: number, y: number];
  const id = ([i, k, y]: Spot) => `${i},${k},${y.toFixed(1)}`;
  /** Every spot reached, with the spots that lead into it. */
  const into = new Map<string, string[]>();
  const queue = place.doors.map(
    ({ inside: d }): Spot => [Math.round(d.x / cell), Math.round(d.z / cell), solids.highest(d.x, d.z, d.y)],
  );
  const exits: string[] = [];
  for (const spot of queue) into.set(id(spot), []);
  for (let spot = queue.pop(); spot; spot = queue.pop()) {
    const [i, k, y] = spot;
    const by = ({ inside: d }: Place['doors'][number]) =>
      Math.hypot(i * cell - d.x, k * cell - d.z) < REACH && Math.abs(y - d.y) < 1;
    if (place.doors.some(by)) exits.push(id(spot));
    for (const [a, b] of [
      [i + 1, k],
      [i - 1, k],
      [i, k + 1],
      [i, k - 1],
    ]) {
      const h = solids.floor(a * cell, b * cell, y);
      if (!Number.isFinite(h)) continue;
      const [x, z] = solids.push(a * cell, b * cell, FOOT.radius);
      if (Math.hypot(x - a * cell, z - b * cell) > 0.01) continue;
      const next: Spot = [a, b, h];
      if (!into.has(id(next))) {
        into.set(id(next), []);
        queue.push(next);
      }
      into.get(id(next))!.push(id(spot));
    }
  }
  const out = new Set(exits);
  for (const spot of out) for (const from of into.get(spot)!) out.add(from);
  return into.size - out.size;
}

test('a pit one cannot climb out of is found', () => {
  assert.equal(traps(hall), 0);
  // A drop of a metre and a half beside the hall: a step is 0.45.
  assert.ok(traps({ ...hall, decks: [...hall.decks, ...floor(5, 8, -5, 5, -9.5)] }) > 0);
});

test('one walks up the ramp, stops at the edge of the floor and at a wall of this height', () => {
  const solids = solidsOf(hall, -8);
  const up = walker(0, -8, 0, 0);
  for (let t = 0; t < 8; t += 1 / 60) walk(up, ahead, solids, 1 / 60);
  assert.ok(up.z > 24 && up.z <= 25, `${up.z}`);
  assert.ok(Math.abs(up.y) < 0.6, `${up.y}`);
  // Up there the wall of the hall does not stand, below it does.
  assert.equal(solidsOf(hall, 0).push(0, -4.9, 0.3)[1], -4.9);
  const back = walker(0, -8, 0, Math.PI);
  for (let t = 0; t < 3; t += 1 / 60) walk(back, ahead, solidsOf(hall, -8), 1 / 60);
  assert.ok(back.z > -4.6 && back.z < -4, `${back.z}`);
  assert.equal(solidsOf(hall, -8).floor(40, 0), Number.POSITIVE_INFINITY);
});

test('a door is used from its own side and level', () => {
  assert.equal(doorAt([hall], undefined, 1, 0, 0)?.place, hall);
  assert.equal(doorAt([hall], undefined, 3, 0, 0), undefined);
  assert.equal(doorAt([hall], hall, 0, -8, 1)?.door, hall.doors[0]);
  assert.equal(doorAt([hall], hall, 0, -4, 1), undefined);
  assert.equal(placeAt([hall], 0, -8, 0), hall);
  assert.equal(placeAt([hall], 0, 0, 0), undefined);
  // In the middle of a jump one is still inside: the server may put a player back there.
  assert.equal(placeAt([hall], 0, -7.1, 0), hall);
});

test('every place in the repository can be come into', () => {
  const dir = path.join(import.meta.dirname, '../../../../assets/places');
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []) {
    const place = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Place;
    assert.equal(`${place.code}.json`, file);
    assert.ok(place.name.uz && place.name.ru && place.name.en, `${file}: names`);
    assert.equal(place.decks.length % 9, 0, `${file}: decks`);
    assert.ok(place.doors.length, `${file}: doors`);
    for (const { street, inside } of place.doors) {
      // The server lets a player on foot jump 18 m at most.
      assert.ok(Math.hypot(street.x - inside.x, street.z - inside.z) < 17, `${file}: a door's two ends are too far`);
      assert.equal(placeAt([place], inside.x, inside.y, inside.z), place, `${file}: no floor inside a door`);
      const [x, z] = solidsOf(place, inside.y).push(inside.x, inside.z, 0.3);
      assert.ok(Math.hypot(x - inside.x, z - inside.z) < 0.01, `${file}: a wall at a door`);
      const porch = city(
        (street.walls ?? []).map((w) => w.outline),
        [],
        () => {},
      );
      const [sx, sz] = porch.push(street.x, street.z, 0.3);
      assert.ok(Math.hypot(sx - street.x, sz - street.z) < 0.01, `${file}: a wall at a door's street side`);
    }
    assert.equal(traps(place), 0, `${file}: there are spots with no way back to a door`);
  }
});

test('the ground round a walled door is a porch; a door without walls has none', () => {
  const walled: Place = {
    ...hall,
    doors: [
      { ...hall.doors[0], street: { x: 0, z: 0, yaw: 0, walls: [{ y: [0, 2], outline: [-2, -3, 2, -3, 2, 1] }] } },
    ],
  };
  const on = porchesOf([hall, walled]);
  assert.ok(on(0, 0) && on(3, 2));
  assert.ok(!on(4, 0) && !on(0, 3));
  assert.ok(!porchesOf([hall])(0, 0));
});
