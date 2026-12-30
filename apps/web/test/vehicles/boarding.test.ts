import assert from 'node:assert/strict';
import test from 'node:test';
import { doorOpen } from '../../src/vehicles/boarding.ts';
import { heroName } from '../../src/vehicles/fleet.ts';

test('the door opens from 0.2 to 0.9 s and shuts from 1.7 to 2.1 s', () => {
  assert.equal(doorOpen(0.2), 0);
  assert.ok(doorOpen(0.55) > 0.2 && doorOpen(0.55) < 0.8);
  assert.equal(doorOpen(0.9), 1);
  assert.equal(doorOpen(1.7), 1);
  assert.ok(doorOpen(2.1) < 0.001 && doorOpen(2.2) < 0.001);
});

test('a rebuilt hero is fetched under the name its registry entry gives', () => {
  assert.equal(heroName('cobalt', true), 'hero-high-cobalt-2.glb');
  assert.equal(heroName('cobalt', false), 'hero-low-cobalt-2.glb');
  assert.equal(heroName('yutong', false), 'hero-low-yutong.glb');
});
