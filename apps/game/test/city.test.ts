import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cityDefaults, streetSpawn } from '../src/city.ts';

const street = { drive: true, bridge: false, tunnel: false, kind: 'primary', lanes: [1, 1] as [number, number] };

test('the start is on the ground street nearest the middle, in the right-hand lane', () => {
  const at = streetSpawn([
    { ...street, bridge: true, width: 8, line: [-50, 0, 50, 0], y: [9, 9] },
    { ...street, kind: 'service', width: 8, line: [-50, 1, 50, 1] },
    { ...street, width: 8, line: [-50, 100, 50, 100], y: [2, 4] },
    { ...street, width: 8, line: [-50, 300, 50, 300] },
  ]);
  // eastwards along z = 100: the right hand is towards +z
  assert.deepEqual(
    at?.map((v) => Math.round(v * 10) / 10 + 0),
    [0, 3.7, 102, 1.6],
  );
  const back = streetSpawn([{ ...street, lanes: [0, 1], width: 8, line: [0, 10, 0, 50] }]);
  assert.deepEqual(back, [0, 0.7, 30, Math.PI], 'one way against the line: faces that way, in the middle');
  assert.equal(streetSpawn([{ ...street, width: 8, line: [0, 10, 0, 50], y: [] }])?.[1], 0.7, 'no heights: flat');
  assert.equal(streetSpawn([]), undefined);
});

test('what is not said is taken from the files; what is said stays', () => {
  const assets = mkdtempSync(path.join(tmpdir(), 'uz3d-city-'));
  const lines: string[] = [];
  const env: NodeJS.ProcessEnv = {};
  assert.equal(
    cityDefaults(env, assets, (l) => lines.push(l)),
    undefined,
  );
  assert.deepEqual([env.GAME_CITY, env.GAME_ROADS], ['prototype', '']);
  assert.deepEqual(lines, ['city: prototype', 'roads: none', 'traffic: 0 cars']);
  mkdirSync(path.join(assets, 'build', 'city'), { recursive: true });
  mkdirSync(path.join(assets, 'city'));
  writeFileSync(path.join(assets, 'build', 'city', 'roads.json'), '{}');
  writeFileSync(path.join(assets, 'city', 'manifest.json'), '{}');
  const found: NodeJS.ProcessEnv = {};
  assert.ok(cityDefaults(found, assets, () => {}));
  assert.deepEqual([found.GAME_CITY, found.GAME_TRAFFIC], ['whole', '500']);
  const said: NodeJS.ProcessEnv = { GAME_CITY: 'prototype', GAME_ROADS: '', GAME_TRAFFIC: '7' };
  cityDefaults(said, assets, () => {});
  assert.deepEqual(said, { GAME_CITY: 'prototype', GAME_ROADS: '', GAME_TRAFFIC: '7' });
  assert.equal(
    cityDefaults({}, undefined, () => {}),
    undefined,
  );
  rmSync(assets, { recursive: true });
});
