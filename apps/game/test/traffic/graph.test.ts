// Which of the two road files the traffic reads.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodeRoads } from '@uz3d/core/roadfile';
import { graphOf } from '../../src/traffic/graph.ts';

const road = (id: string, drive: boolean) => ({
  id,
  a: `${id}a`,
  b: `${id}b`,
  line: [0, 0, 50, 0],
  lanes: [1, 1] as [number, number],
  width: 6,
  speed: 30,
  kind: 'residential',
  drive,
  bridge: false,
  tunnel: false,
});

test('roads.bin is read when it keeps the closed roads and is not older than roads.json', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-graph-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const json = path.join(dir, 'roads.json'),
    bin = path.join(dir, 'roads.bin');
  const graph = { turns: [], signals: [] };
  fs.writeFileSync(json, JSON.stringify({ ...graph, roads: [road('json', true)] }));
  const first = () => graphOf(json).roads[0].id;
  assert.equal(first(), 'json', 'no roads.bin');
  fs.writeFileSync(bin, encodeRoads({ ...graph, roads: [road('old', true)] }));
  assert.equal(first(), 'json', 'a roads.bin from before it kept the closed roads');
  fs.writeFileSync(bin, encodeRoads({ ...graph, roads: [road('bin', true), road('shut', false)] }));
  assert.equal(first(), 'bin');
  assert.equal(graphOf(json).roads[1].drive, false);
  fs.writeFileSync(bin, fs.readFileSync(bin).subarray(0, 20));
  t.mock.method(console, 'error', () => {});
  assert.equal(first(), 'json', 'a half written roads.bin');
  fs.utimesSync(bin, new Date(0), new Date(0));
  assert.equal(first(), 'json', 'a roads.bin older than roads.json');
});
