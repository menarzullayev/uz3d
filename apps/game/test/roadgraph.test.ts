import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { type DrawnRoad, encodeRoads } from '@uz3d/core/roadfile';
import { roadGraph } from '../src/roadgraph.ts';

const folders: string[] = [];
const folder = () => folders[folders.push(mkdtempSync(path.join(tmpdir(), 'uz3d-roads-'))) - 1];
after(() => {
  for (const f of folders) rmSync(f, { recursive: true });
});
const road = (id: string, drive: boolean): DrawnRoad => ({
  id,
  a: '1',
  b: '2',
  line: [0, 0, 10, 0],
  y: [1, 2],
  lanes: [1, 1],
  width: 6,
  speed: 60,
  kind: 'primary',
  drive,
  bridge: false,
  tunnel: false,
});
const graph = (...ids: string[]) => ({ roads: ids.map((id) => road(id, id !== 'path')), turns: [], signals: ['1'] });

test('the compact file beside roads.json wins, without it roads.json is read; footpaths are left out', () => {
  const f = folder();
  const json = path.join(f, 'roads.json');
  writeFileSync(json, JSON.stringify(graph('from-json', 'path')));
  assert.deepEqual(
    roadGraph(json).roads.map((r) => r.id),
    ['from-json'],
  );
  assert.equal(roadGraph(json), roadGraph(json), 'read once');

  const g = folder();
  writeFileSync(path.join(g, 'roads.json'), JSON.stringify(graph('from-json')));
  writeFileSync(path.join(g, 'roads.bin'), encodeRoads(graph('from-bin', 'path')));
  const { roads, signals } = roadGraph(path.join(g, 'roads.json'));
  assert.deepEqual([roads.length, roads[0].id, [...roads[0].line], signals], [1, 'from-bin', [0, 0, 10, 0], ['1']]);
});

test('a broken file is an error that says so', () => {
  const f = folder();
  writeFileSync(path.join(f, 'roads.bin'), 'nothing');
  assert.throws(() => roadGraph(path.join(f, 'roads.json')), /not a road file/);
});
