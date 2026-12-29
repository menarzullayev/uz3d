import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SPOTS, startWatchers, WATCHERS, watchers } from '../../src/people/watchers.ts';

test('they look up, film and clap, stand apart, and a child is beside a grown-up on every tier', () => {
  const all = watchers(301, false, 40);
  for (const many of Object.values(WATCHERS)) {
    const souls = all.slice(0, many);
    const young = souls.filter((s) => s.look.child);
    assert.ok(young.length >= 1);
    for (const child of young)
      assert.ok(souls.some((s) => !young.includes(s) && Math.hypot(s.ahead - child.ahead, s.side - child.side) < 1));
    for (const [i, a] of souls.entries())
      for (const b of souls.slice(i + 1)) assert.ok(Math.hypot(a.ahead - b.ahead, a.side - b.side) >= 0.5, `${i}`);
  }
  assert.deepEqual(new Set(all.map((s) => s.action)), new Set(['lookup', 'film', 'clap']));
  for (const s of all.filter((s) => s.action === 'film')) assert.ok(s.look.layers.some((l) => l.name === 'telefon'));
});

test('a crowd comes out to the show where one is near, faces it, and goes home after', () => {
  const people: { yaw: number; position: THREE.Vector3; action?: string }[] = [];
  const made: { motion: { clip?: string; time: number } }[] = [];
  const crowd = {
    add: (_: object, at: { position: THREE.Vector3; yaw: number; action?: string }) => {
      people.push(at);
      const person = { ...at, speed: 0, motion: { clip: at.action, time: 0 } };
      made.push(person);
      return person;
    },
    remove() {},
    clips: new Proxy({}, { get: () => ({ start: 0, frames: 36, speed: 0 }) }),
    seconds: () => 2,
  };
  const { at, sees } = SPOTS[0];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(at.x + 30, 2, at.z);
  const now = { show: { at: 1 } as { at: number } | undefined };
  const out = startWatchers(new THREE.Scene(), crowd as never, camera, {
    tier: 'mid',
    winter: false,
    show: () => now.show as never,
    floor: () => 0,
  });
  out.update(0.1);
  assert.equal(out.count(), WATCHERS.mid);
  assert.equal(out.crowds[1].people.length, 0);
  // Not everybody claps as one.
  out.update(0.1);
  assert.ok(new Set(made.filter((p) => p.motion.clip === 'clap').map((p) => p.motion.time)).size > 1);
  for (const p of people) {
    const [dx, dz] = [sees.x - p.position.x, sees.z - p.position.z];
    assert.ok((Math.sin(p.yaw) * dx + Math.cos(p.yaw) * dz) / Math.hypot(dx, dz) > 0.95);
  }
  now.show = undefined;
  // The middle just out of the picture, the crowd's edge still in it: they stay.
  camera.position.set(at.x + 30, 1, at.z);
  camera.lookAt(at.x, 1, at.z);
  camera.rotateY((29 * Math.PI) / 180);
  out.update(0.1);
  assert.equal(out.count(), WATCHERS.mid);
  camera.rotation.set(0, Math.PI, 0);
  camera.position.z += 100;
  out.update(0.1);
  assert.equal(out.count(), 0);
});

test('each crowd comes out to its own show', () => {
  const crowd = {
    add: (_: object, at: object) => ({ ...at, speed: 0, motion: { clip: '', time: 0 } }),
    remove() {},
    clips: new Proxy({}, { get: () => ({ start: 0, frames: 36, speed: 0 }) }),
    seconds: () => 2,
  };
  const { at } = SPOTS[2];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(at.x + 30, 2, at.z);
  const on = { kind: 'fireworks' };
  const out = startWatchers(new THREE.Scene(), crowd as never, camera, {
    tier: 'low',
    winter: false,
    show: (kind) => (kind === on.kind ? ({ at: 1 } as never) : undefined),
    floor: () => 0,
  });
  out.update(0.1);
  assert.equal(out.count(), 0);
  on.kind = 'fountain';
  out.update(0.1);
  assert.equal(out.count(), WATCHERS.low);
});
