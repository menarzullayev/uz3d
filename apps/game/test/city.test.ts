import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cityDefaults, cityVersion, ROOM, type Spawn, startPlaces, streetSpawn } from '../src/city.ts';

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

test('nobody appears inside another: a free place on a street near the wanted one, facing its way', () => {
  const two = { ...street, width: 8, line: [-500, 0, 500, 0] };
  const place = startPlaces([two, { ...two, kind: 'service', line: [-500, 3, 500, 3] }]);
  const wanted: Spawn = [0, 0.7, -2, -Math.PI / 2];
  assert.equal(place(wanted, []), wanted, 'free: as it was');
  const there = { x: 0, y: 0.7, z: -2 };
  assert.equal(place(wanted, [{ ...there, y: 9 }]), wanted, 'on a bridge above: not in the way');

  // everybody who comes is put down and stays, apart from each other: the street has some ninety places
  const bodies = [there];
  for (let i = 0; i < 90; i++) {
    const [x, y, z, yaw] = place(wanted, bodies);
    assert.ok(
      bodies.every((b) => Math.hypot(b.x - x, b.z - z) >= ROOM),
      `the car ${i} appears inside another`,
    );
    assert.equal(y, 0.7);
    // the right-hand lane of the way it faces, along the street: never the service road
    assert.ok(Math.abs(Math.cos(yaw)) < 1e-9, 'faces along the street');
    assert.equal(Math.abs(z - Math.sin(yaw) * 2) < 1e-9, true, `lane of ${z} facing ${yaw}`);
    bodies.push({ x, y, z });
  }
  assert.ok(Math.max(...bodies.map((b) => Math.abs(b.x))) < 500, 'as near as there is room');
  // when the street is full the wanted place is kept rather than nobody let in
  const short = startPlaces([{ ...two, line: [0, 0, 30, 0] }]);
  const all = [there, { x: 10, y: 0.7, z: 2 }, { x: 20, y: 0.7, z: -2 }];
  assert.equal(short(wanted, all), wanted);
});

test('the version of the city is that of its manifest, and a manifest that cannot be read stops nothing', () => {
  const assets = mkdtempSync(path.join(tmpdir(), 'uz3d-version-'));
  const said: string[] = [];
  try {
    assert.equal(
      cityVersion(assets, (l) => void said.push(l)),
      undefined,
    );
    assert.match(said[0]!, /manifest is not readable/);
    mkdirSync(path.join(assets, 'city'));
    const manifest = {
      format: 1,
      version: 'a1b2c3',
      created: '2026-12-27T00:00:00Z',
      sources: [],
      layers: {},
      logic: [],
    };
    writeFileSync(path.join(assets, 'city', 'manifest.json'), JSON.stringify(manifest));
    assert.equal(
      cityVersion(assets, (l) => void said.push(l)),
      'a1b2c3',
    );
  } finally {
    rmSync(assets, { recursive: true, force: true });
  }
});
