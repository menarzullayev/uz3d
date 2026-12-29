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
  // Made while the back is turned, then looked at.
  camera.rotation.y = Math.PI;
  now.show = { at: 30.3 };
  festive.update(0.1);
  assert.equal(people.size, Math.min(GUESTS.high, wedding().length));
  camera.rotation.y = 0;
  festive.update(0.1);
  const drummer = festive.people[wedding().findIndex((s) => s.action === 'doira')];
  // 30.3 s is a quarter into a bar of 1.2 s: the same quarter of the clip.
  assert.ok(Math.abs((drummer.motion as { time: number }).time - 9) < 1e-6);
  now.show = undefined;
  festive.update(0.1);
  assert.ok(people.size > 0, 'somebody is looking');
  const after = festive.people as unknown as { action?: string; motion: { time: number } }[];
  const of = (action: string) => after[wedding().findIndex((s) => s.action === action)];
  assert.equal(of('dance').action, undefined);
  assert.equal(of('doira').action, 'doira');
  assert.equal(of('doira').motion.time, 0);
  camera.rotation.y = Math.PI;
  festive.update(0.1);
  assert.equal(people.size, 0);
});

test('a weak phone draws fewer of them, and nobody appears in front of one', () => {
  const { people, camera, now, festive } = scene('low');
  camera.position.z = TOYXONA.z + 20;
  festive.update(20);
  now.show = { at: 60 };
  festive.update(0.1);
  assert.equal(people.size, 0);
  // Not at a hundred metres either, where one still sees them come.
  camera.position.z = TOYXONA.z + 100;
  festive.update(0.1);
  assert.equal(people.size, 0);
  camera.rotation.y = Math.PI;
  festive.update(0.1);
  assert.equal(people.size, GUESTS.low);
});

test('one who loads the game facing the wedding sees it at once', () => {
  const { people, camera, now, festive } = scene();
  camera.position.z = TOYXONA.z + 20;
  now.show = { at: 60 };
  festive.update(0.1);
  assert.equal(people.size, Math.min(GUESTS.high, wedding().length));
});

test('the yard lies before the gate whichever way it faces', () => {
  const south = spot(2, 1, { x: 10, z: 20, yaw: 0 });
  assert.deepEqual([south.x, south.z], [11, 22]);
  const east = spot(2, 1, { x: 10, z: 20, yaw: Math.PI / 2 });
  assert.ok(Math.abs(east.x - 12) < 1e-9 && Math.abs(east.z - 19) < 1e-9);
});

test('people made before the ground has come are set down on it when it does', () => {
  let ground = 0;
  const crowd = {
    add: (_: object, at: { position: THREE.Vector3 }) => ({ ...at, speed: 0, motion: { clip: '', time: 0 } }),
    remove() {},
    clips: new Proxy({}, { get: () => ({ start: 0, frames: 36, speed: 0 }) }),
    seconds: () => 1.2,
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(TOYXONA.x, 2, TOYXONA.z + 20);
  const festive = startFestive(scene, crowd as never, camera, {
    tier: 'low',
    winter: false,
    show: () => ({ at: 1 }) as never,
    floor: () => ground,
  });
  festive.update(0.1);
  assert.equal(festive.people[0].position.y, 0);
  ground = 4.2;
  festive.update(1);
  assert.ok(festive.people.every((p) => p.position.y === 4.2));
  assert.equal(scene.children[0].position.y, 4.2);
});

test('an aisle to the couple is left open, and nobody stands in anybody else', () => {
  const all = wedding(false);
  // Nobody but the couple in the strip before the gate: not a guest, not a dancer, not one of the band.
  for (const s of all.slice(2)) assert.ok(Math.abs(s.side) >= 1.3, `${s.action} ${s.ahead} ${s.side}`);
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) assert.ok(Math.hypot(a.ahead - b.ahead, a.side - b.side) >= 0.4, `${i}`);
});

test('its lamps go up with it, follow the ground and come down; a coming car is heeded ahead of time', () => {
  let ground = 0;
  let hung: { y: number; height: number }[] = [];
  const movers: object[] = [];
  const crowd = {
    add: (_: object, at: { position: THREE.Vector3; yaw: number }) => ({
      ...at,
      speed: 0,
      motion: { clip: '', time: 0 },
    }),
    remove() {},
    clips: new Proxy({}, { get: () => ({ start: 0, frames: 36, speed: 0 }) }),
    seconds: () => 1.2,
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(TOYXONA.x, 2, TOYXONA.z + 20);
  const now = { show: { at: 1 } as { at: number } | undefined };
  const festive = startFestive(new THREE.Scene(), crowd as never, camera, {
    tier: 'high',
    winter: false,
    show: () => now.show as never,
    floor: () => ground,
    lamps: { set: (_, lamps) => void (hung = [...lamps]) },
    movers: () => movers as never,
  });
  festive.update(0.1);
  assert.equal(hung.length, 3);
  ground = 4.2;
  festive.update(1);
  assert.ok(hung.every((l) => Math.abs(l.y - l.height - 4.2) < 1e-9));
  // A car eight metres off, coming at the bride: she is on her way out before it is upon her.
  const bride = festive.people[0];
  const { x, z } = bride.position;
  movers.push({ x: x - 8, y: 4.2, z, yaw: Math.PI / 2, halfWidth: 1, halfLength: 2.3, speed: 9 });
  festive.update(0.2);
  assert.ok(Math.abs(bride.position.z - z) > 0.1, 'stepped aside');
  movers.length = 0;
  now.show = undefined;
  camera.rotation.y = Math.PI;
  festive.update(0.1);
  assert.equal(hung.length, 0);
});
