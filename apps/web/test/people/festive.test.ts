import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GUESTS, spot, startFestive, TOYXONA, wedding } from '../../src/people/festive.ts';

test('a wedding has the couple, the band with their instruments, and every child beside a grown-up', () => {
  const all = wedding(false);
  const [bride, groom] = all;
  assert.equal(bride.look.body, 'f');
  assert.ok(bride.look.layers.some((l) => l.name === 'koylak'));
  assert.equal(groom.look.body, 'm');
  for (const name of ['karnay', 'surnay', 'doira']) {
    const players = all.filter((s) => s.action === name);
    assert.ok(players.length > 0 && players.every((s) => s.look.layers.some((l) => l.name === name)), name);
  }
  // The weakest tier still has all of the band.
  assert.ok(all.slice(0, GUESTS.low).some((s) => s.action === 'doira'));
  assert.ok(all.every((s) => s.look.layers.length <= 4));
  const grown = all.filter((s) => !s.look.child);
  const children = all.filter((s) => s.look.child);
  assert.ok(children.length > 0);
  for (const c of children) assert.ok(grown.some((g) => Math.hypot(g.ahead - c.ahead, g.side - c.side) < 1));
});

function scene(tier: keyof typeof GUESTS = 'high') {
  const people = new Set<object>();
  const crowd = {
    add: (look: { body: string }, at: { position: THREE.Vector3; action?: string }) => {
      const p = { ...at, speed: 0, motion: { clip: at.action, time: 0 }, look };
      people.add(p);
      return p;
    },
    remove: (p: object) => void people.delete(p),
    clips: new Proxy({}, { get: () => ({ start: 0, frames: 36, speed: 0 }) }),
    seconds: () => 1.2,
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(TOYXONA.x, 2, TOYXONA.z + 100);
  const now = { show: undefined as { at: number } | undefined };
  const festive = startFestive(new THREE.Scene(), crowd as never, camera, {
    tier,
    winter: false,
    show: () => now.show as never,
    floor: () => 0,
  });
  return { people, camera, now, festive };
}

test('the guests come with the show, keep its time with their hands, and leave when nobody looks', () => {
  const { people, camera, now, festive } = scene();
  festive.update(0.1);
  assert.equal(people.size, 0);
  now.show = { at: 30.3 };
  festive.update(0.1);
  assert.equal(people.size, Math.min(GUESTS.high, wedding().length));
  const drummer = festive.people[wedding().findIndex((s) => s.action === 'doira')];
  // 30.3 s is a quarter into a bar of 1.2 s: the same quarter of the clip.
  assert.ok(Math.abs((drummer.motion as { time: number }).time - 9) < 1e-6);
  now.show = undefined;
  festive.update(0.1);
  assert.ok(people.size > 0, 'somebody is looking');
  camera.rotation.y = Math.PI;
  festive.update(0.1);
  assert.equal(people.size, 0);
});

test('a weak phone draws fewer of them, and nobody appears in front of one', () => {
  const { people, camera, now, festive } = scene('low');
  camera.position.z = TOYXONA.z + 20;
  now.show = { at: 60 };
  festive.update(0.1);
  assert.equal(people.size, 0);
  camera.rotation.y = Math.PI;
  festive.update(0.1);
  assert.equal(people.size, GUESTS.low);
});

test('the yard lies before the gate whichever way it faces', () => {
  const south = spot(2, 1, { x: 10, z: 20, yaw: 0 });
  assert.deepEqual([south.x, south.z], [11, 22]);
  const east = spot(2, 1, { x: 10, z: 20, yaw: Math.PI / 2 });
  assert.ok(Math.abs(east.x - 12) < 1e-9 && Math.abs(east.z - 19) < 1e-9);
});
