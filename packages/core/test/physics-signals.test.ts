import assert from 'node:assert/strict';
import test from 'node:test';
import { CYCLE, colour, junctions, type SignalRoad, WAVE, walk } from '../src/physics/signals.ts';

const road = (a: string, b: string, line: number[], lanes: [number, number] = [1, 1]): SignalRoad => ({
  nodes: [a, b],
  line,
  lanes,
});
/** A crossing at x = 0 with a light on the stop line 20 m before it, and another 300 m further east. */
const roads = [
  road('w', 'line', [-200, 0, -20, 0]),
  road('line', 'c', [-20, 0, 0, 0]),
  road('c', 'n', [0, 0, 0, -200]),
  road('c', 's', [0, 0, 0, 200]),
  road('c', 'mid', [0, 0, 150, 0]),
  road('mid', 'd', [150, 0, 300, 0]),
  road('d', 'e', [300, 0, 500, 0]),
  road('d', 'f', [300, 0, 300, 200]),
  road('d', 'g', [300, 0, 300, -200]),
];
const EAST = Math.PI / 2,
  NORTH = Math.PI;
const all = junctions(roads, ['line', 'c', 'd', 'mid', 'nowhere']);

test('a light at the stop line and one at the crossing are one junction', () => {
  assert.equal(all.size, 4);
  assert.equal(all.get('line'), all.get('c'));
  assert.deepEqual([all.get('c')!.x, all.get('c')!.z], [0, 0]);
  // A light for people on foot, away from any crossing, stands for itself.
  assert.equal(all.get('mid')!.x, 150);
});

test('crossing streets are never green together, and each gets its turn', () => {
  const j = all.get('c')!;
  let green = 0;
  for (let t = 0; t < CYCLE; t += 0.5) {
    const [a, b] = [colour(j, EAST, t), colour(j, NORTH, t)];
    assert.ok(a === 'red' || b === 'red', `at ${t} s: ${a} and ${b}`);
    assert.equal(colour(j, EAST + Math.PI, t), a, 'both ways of a street alike');
    if (a === 'green') green += 0.5;
    if (walk(j, EAST, t) !== 'stop') assert.equal(colour(j, NORTH, t), 'red', 'walking beside green traffic only');
  }
  assert.equal(green, 26);
});

test('driving at the wave speed, green at one crossing is green at the next', () => {
  const [a, b] = [all.get('c')!, all.get('d')!];
  for (let t = 0; t < CYCLE; t += 1) assert.equal(colour(b, EAST, t + 300 / WAVE), colour(a, EAST, t), `${t}`);
});
