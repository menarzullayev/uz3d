import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { type Keys, walk, walker } from '../../src/people/foot.ts';
import { doorAt, type Place, placeAt, solidsOf } from '../../src/people/places.ts';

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
    }
  }
});
