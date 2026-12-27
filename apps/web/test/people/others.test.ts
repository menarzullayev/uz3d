// Other players are drawn as people only while they are out of their cars.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Flag, Gesture } from '@uz3d/core';
import * as THREE from 'three';
import { startOthers } from '../../src/people/others.ts';

test('a player on foot appears, moves, and disappears on getting into a car', () => {
  const people = new Set<{ position: THREE.Vector3; speed: number }>();
  const crowd = {
    add: () => {
      const p = { position: new THREE.Vector3(), yaw: 0, speed: 0 };
      people.add(p);
      return p;
    },
    remove: (p: { position: THREE.Vector3; speed: number }) => void people.delete(p),
  };
  let list: object[] = [];
  const ctx = { find: () => ({ others: () => list }) };
  const update = startOthers(ctx as never, crowd as never, false);
  const at = (x: number, flags: number, kind = 'player') => ({
    id: 7,
    x,
    y: 0,
    z: 0,
    yaw: 0,
    speed: -1.5,
    flags,
    look: { kind },
  });

  list = [at(1, 0), at(2, Flag.OnFoot, 'parked')];
  update();
  assert.equal(people.size, 0);
  list = [at(3, Flag.OnFoot)];
  update();
  list = [at(4, Flag.OnFoot | Flag.Lights)];
  update();
  assert.equal(people.size, 1);
  const [p] = people;
  assert.deepEqual([p.position.x, p.speed], [4, 1.5]);
  list = [at(4, Flag.OnFoot | Flag.Air)];
  update();
  assert.equal((p as { airborne?: boolean }).airborne, true);
  const acts = () => (p as { action?: string }).action;
  list = [at(4, Flag.OnFoot | Gesture.Dance)];
  update();
  assert.equal(acts(), 'dance');
  list = [at(4, Flag.OnFoot | Gesture.Bow)];
  update();
  (p as { action?: string }).action = undefined; // the bow is done, its number still comes
  update();
  assert.equal(acts(), undefined);
  list = [at(4, Flag.OnFoot | Gesture.Sit)];
  update();
  assert.equal(acts(), 'rest');
  list = [at(5, 0)];
  update();
  assert.equal(people.size, 0);
});

test('nobody is seen gesturing beside children', () => {
  const made: { action?: string }[] = [];
  const crowd = {
    add: () => {
      made.push({ position: new THREE.Vector3(), yaw: 0, speed: 0 } as never);
      return made[0];
    },
    remove: () => {},
  };
  const r = { id: 7, x: 5, y: 0, z: 0, yaw: 0, speed: 0, flags: Flag.OnFoot | Gesture.Dance, look: { kind: 'player' } };
  let near = true;
  const update = startOthers({ find: () => ({ others: () => [r] }) } as never, crowd as never, false, () => near);
  update();
  assert.equal(made[0].action, undefined);
  near = false;
  update();
  assert.equal(made[0].action, 'dance');
});
