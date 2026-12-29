import assert from 'node:assert/strict';
import test from 'node:test';
import { parentTile, parseTileKey, type TileId, tileBounds, tileKey } from '@uz3d/core';
import { distance, evict, plan, type View } from '../../src/world/select.ts';

const view: View = { x: 100, z: 100, dx: 1, dz: 0, far: 3000, detail: 1.5 };
const everywhere = () => true;
const area = (tiles: TileId[]) => tiles.reduce((sum, t) => sum + tileBounds(t).size ** 2, 0);
/** Every point within view lies on one of the tiles. */
const covers = (tiles: TileId[]) =>
  [10, 500, 1500, 2900].every((r) =>
    Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).every((a) =>
      tiles.some((t) => distance(t, view.x + r * Math.cos(a), view.z + r * Math.sin(a)) === 0),
    ),
  );
/** No tile lies over another: none is an ancestor of another. */
const apart = (tiles: TileId[]) => {
  const keys = new Set(tiles.map(tileKey));
  assert.equal(keys.size, tiles.length);
  for (let t of tiles)
    while (t.level < 4) {
      t = parentTile(t);
      assert.ok(!keys.has(tileKey(t)), `${tileKey(t)} covers a shown tile`);
    }
};

test('detail near the camera, coarse far away, all of the view covered once', () => {
  const { show, load } = plan(view, everywhere, everywhere);
  assert.deepEqual(load, []);
  apart(show);
  assert.equal(show.find((t) => distance(t, view.x, view.z) === 0)?.level, 0);
  for (const t of show) assert.ok(t.level > 0 ? distance(t, view.x, view.z) >= 256 * 2 ** t.level * 1.5 : true);
  assert.ok(covers(show));
});

test('what is missing is loaded nearest and ahead first, and coarse stands in until all four are there', () => {
  const nothing = plan(view, everywhere, () => false);
  assert.deepEqual(nothing.show, []);
  assert.ok(nothing.load.length > 0);
  const order = nothing.load.filter((t) => t.level === 0);
  const rank = (ix: number, iz: number) => order.findIndex((t) => t.ix === ix && t.iz === iz);
  assert.ok(rank(2, 0) < rank(-2, 0), 'ahead before behind');
  assert.ok(rank(0, 0) < rank(2, 0), 'near before far');

  const coarse = new Set(
    plan(view, everywhere, () => false)
      .load.filter((t) => t.level === 4)
      .map(tileKey),
  );
  const standing = plan(view, everywhere, (key) => coarse.has(key));
  assert.deepEqual(standing.show.map(tileKey).sort(), [...coarse].sort());

  // Three of four children loaded: the parent stays.
  const full = plan(view, everywhere, everywhere).show;
  const missing = tileKey({ level: 0, ix: 0, iz: 0 });
  const almost = plan(view, everywhere, (key) => key !== missing);
  apart(almost.show);
  assert.ok(almost.show.some((t) => tileKey(t) === '1/0_0'));
  assert.ok(!almost.show.some((t) => t.level === 0 && t.ix < 2 && t.iz < 2 && t.ix >= 0 && t.iz >= 0));
  assert.equal(area(almost.show), area(full));
  assert.deepEqual(almost.load.map(tileKey), [missing]);
});

test('moving away keeps the finer tiles until the coarse one has arrived', () => {
  const near = new Set(plan(view, everywhere, everywhere).show.map(tileKey));
  const away = plan({ ...view, detail: 0.01 }, everywhere, (key) => near.has(key));
  apart(away.show);
  assert.ok(covers(away.show));
});

test('tiles the city does not have are neither waited for nor loaded', () => {
  const half = (t: TileId) => tileBounds(t).x >= 0;
  const { show, load } = plan(view, half, (key) => key !== '0/1_0');
  apart(show);
  assert.ok(show.every(half) && load.every(half));
});

test('over the budget the longest unused go first, never what is drawn', () => {
  const loaded: [string, number, number][] = [
    ['a', 100, 1],
    ['b', 100, 3],
    ['c', 100, 2],
    ['d', 100, 0],
  ];
  assert.deepEqual(evict(loaded, new Set(['d']), 250), ['a', 'c']);
  assert.deepEqual(evict(loaded, new Set(['a', 'b', 'c', 'd']), 0), []);
  assert.deepEqual(evict(loaded, new Set(), 400), []);
});

test('a late tile far away leaves its own gap and takes no detail from the camera', () => {
  const full = plan(view, everywhere, everywhere).show;
  const drawn = new Set(full.map(tileKey));
  const late = full
    .filter((t) => t.level < 4)
    .sort((a, b) => distance(b, view.x, view.z) - distance(a, view.x, view.z))[0];
  // The tile, what lies under it and everything between it and the block of 4 km are not there.
  const under = (t: TileId) => {
    while (t.level < late.level) t = parentTile(t);
    return tileKey(t) === tileKey(late);
  };
  const missing = new Set([tileKey(late)]);
  for (let t = late; t.level < 3; ) {
    t = parentTile(t);
    missing.add(tileKey(t));
  }
  const next = plan(view, everywhere, (key) => !missing.has(key) && !under(parseTileKey(key)), drawn);
  apart(next.show);
  assert.equal(next.show.find((t) => distance(t, view.x, view.z) === 0)?.level, 0);
  assert.equal(next.show.length, full.length - 1);
  assert.ok(next.load.some((t) => tileKey(t) === tileKey(late)));
});

test('what is loaded is drawn even when it covers only a part, and what the view wants is kept', () => {
  const far: View = { ...view, detail: 0.01, x: -5000, z: 100 };
  const child = { level: 3, ix: -2, iz: 0 };
  const partial = plan(far, everywhere, (key) => key === tileKey(child));
  assert.ok(partial.show.some((t) => tileKey(t) === tileKey(child)));
  // All but one near tile: the loaded ones wait behind their parent and must not be thrown away.
  const missing = tileKey({ level: 0, ix: 0, iz: 0 });
  const held = plan(view, everywhere, (key) => key !== missing);
  assert.ok(held.keep.has(tileKey({ level: 0, ix: 1, iz: 0 })));
  assert.ok(!held.show.some((t) => tileKey(t) === tileKey({ level: 0, ix: 1, iz: 0 })));
});

test('from high up less of the city is in full detail, and all of it is still covered', () => {
  const fine = (up: number) => plan({ ...view, up }, everywhere, everywhere).show.filter((t) => t.level === 0).length;
  const { show } = plan({ ...view, up: 250 }, everywhere, everywhere);
  assert.ok(covers(show));
  apart(show);
  assert.equal(fine(2), fine(0), 'a car is not high');
  assert.ok(fine(250) < fine(0) && fine(1000) === 0, `${fine(0)}, ${fine(250)}, ${fine(1000)}`);
});
