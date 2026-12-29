// Street furniture stands on the kerbs of main streets and leaves every way across them open.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TileLogic } from '@uz3d/core';
import { crossingSign, furniture } from '../../src/landmarks/street.ts';

type Road = TileLogic['roads'][number];
const road = (id: string, line: number[], extra: Partial<Road> = {}): Road => ({
  id,
  nodes: [`${id}a`, `${id}b`],
  line,
  y: Array.from({ length: line.length / 2 }, () => 0),
  width: 10,
  lanes: [2, 2],
  kind: 'secondary',
  speed: 60,
  ...extra,
});
const tile = (extra: Partial<TileLogic>): TileLogic => ({
  buildings: [],
  posts: [],
  roads: [],
  turns: [],
  signals: [],
  heights: Array.from({ length: 289 }, () => 0),
  ...extra,
});
/** A main street along +x through z = 100, crossed by a footway at x = 60, with a zebra at x = 150. */
const street = furniture([
  {
    x: 0,
    z: 0,
    tile: tile({
      roads: [
        road('main', [20, 100, 220, 100], { nodes: ['start', 'lights'] }),
        road('path', [60, 80, 60, 120], { kind: 'footway', width: 2, lanes: [0, 0] }),
      ],
      zebras: [[150, 100, 1, 0, 10]],
      signals: ['lights'],
    }),
  },
]);

test('a fence runs along both kerbs and leaves the crossing way and the zebra open', () => {
  const fence = street['prop-fence'];
  assert.ok(fence.length > 150, `${fence.length} pieces`);
  for (const f of fence) {
    assert.equal(Math.abs(f.z - 100), 5.5);
    // Along the street: the panel's length is its X.
    assert.ok(Math.abs(Math.cos(f.yaw)) > 0.999);
    assert.ok(Math.abs(f.x - 60) >= 2.2, `across the footway at ${f.x}`);
    assert.ok(Math.abs(f.x - 150) >= 4, `across the zebra at ${f.x}`);
  }
  assert.deepEqual(new Set(fence.map((f) => Math.sign(f.z - 100))), new Set([1, -1]));
});

test('flags on one side, a camera at the lights, a sign on each kerb facing those who come', () => {
  assert.equal(street['prop-flagpole'].length, 6);
  // The cloth goes out from the pole, away from the street.
  assert.ok(street['prop-flagpole'].every((f) => f.z > 105 && Math.sin(f.yaw) < -0.999));
  assert.equal(street['prop-camera'].length, 1);
  assert.ok(Math.hypot(street['prop-camera'][0].x - 220, street['prop-camera'][0].z - 100) < 12);
  const [right, left] = street.zebra;
  // Driving +x, the right-hand kerb is at +z: that sign stands before the zebra and looks back at the driver.
  assert.deepEqual([right.x, right.z], [147.6, 105.6]);
  assert.ok(Math.sin(right.yaw) < -0.999);
  assert.deepEqual([left.x, left.z], [152.4, 94.4]);
  assert.ok(Math.sin(left.yaw) > 0.999);
});

test('nothing on a side street, on a bridge or in a tunnel', () => {
  const none = furniture([
    {
      x: 0,
      z: 0,
      tile: tile({
        roads: [
          road('quiet', [20, 40, 220, 40], { kind: 'residential' }),
          road('tunnel', [20, 100, 220, 100], { y: [-8, -8] }),
        ],
      }),
    },
  ]);
  assert.equal(none['prop-fence'].length + none['prop-flagpole'].length, 0);
});

test('a tile border changes neither the spacing nor the ground', () => {
  const flat = (y: number) => Array.from({ length: 289 }, () => y);
  // One road from x = 100 to 300, cut at the border x = 256; the next tile's ground lies half a metre higher.
  const cut = furniture([
    { x: 0, z: 0, tile: tile({ roads: [road('a', [100, 100, 256, 100], { nodes: ['s', 'c1'] })] }) },
    {
      x: 256,
      z: 0,
      tile: tile({
        heights: flat(0.5),
        roads: [road('b', [0, 100, 44, 100], { nodes: ['c1', 'e'], y: [0.5, 0.5] })],
        zebras: [[1, 40, 1, 0, 10]],
      }),
    },
  ]);
  const steps = (xs: number[]) =>
    new Set(
      xs
        .sort((a, b) => a - b)
        .slice(1)
        .map((x, i) => Math.round(x - xs[i])),
    );
  assert.deepEqual(steps(cut['prop-fence'].filter((f) => f.z > 100).map((f) => f.x)), new Set([2]));
  assert.deepEqual(steps(cut['prop-flagpole'].map((f) => f.x)), new Set([36]));
  // The sign 2.4 m before that zebra stands across the border, on the first tile's ground.
  assert.deepEqual(new Set(cut.zebra.map((f) => f.y)), new Set([0, 0.5]));
});

test('the square round Chorsu stands on the ground of its tile', () => {
  const square = furniture([{ x: -3840, z: -1792, tile: tile({ heights: Array.from({ length: 289 }, () => -15) }) }]);
  assert.ok(square['prop-bench'].length > 0);
  assert.ok(square['prop-bench'].every((s) => s.y === -15));
});

test('a bulb hangs under every umbrella and roof of the market', () => {
  const square = furniture([{ x: -3840, z: -1792, tile: tile({ heights: Array.from({ length: 289 }, () => -15) }) }]);
  const stalls = Object.entries(square)
    .filter(([code]) => /^(stall-|prop-bazaar-row)/.test(code))
    .flatMap(([, spots]) => spots);
  assert.equal(square.bulb.length, stalls.length);
  assert.equal(stalls.length, 36, 'the mesh holds forty');
  for (const { x, y, z } of square.bulb) {
    assert.ok(y > -13 && y < -12.4, 'over the head and under the roof');
    assert.ok(stalls.some((s) => Math.hypot(s.x - x, s.z - z) < 0.3));
  }
});

test('the crossing sign is a small thing with a face', () => {
  const sign = crossingSign();
  sign.computeBoundingBox();
  assert.ok(sign.getAttribute('color'));
  assert.ok(sign.getAttribute('position').count / 3 < 80, 'too many triangles');
  assert.ok((sign.boundingBox?.max.y ?? 0) < 3);
  // Seen from behind it is bare metal, not blue.
  const [normal, colour] = [sign.getAttribute('normal'), sign.getAttribute('color')];
  let behind = 0;
  for (let i = 0; i < normal.count; i++)
    if (normal.getZ(i) < -0.9 && Math.abs(sign.getAttribute('position').getX(i)) > 0.3) {
      assert.ok(colour.getZ(i) - colour.getX(i) < 0.1, 'blue on the back');
      behind++;
    }
  assert.ok(behind > 0);
});
