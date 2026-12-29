import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { aloft, NAVRUZ, navruz, SUMALAK, startNavruz, stirring } from '../../src/people/navruz.ts';

test('sumalak: a stirrer, a doira, and every child beside a grown-up, on every tier', () => {
  const all = navruz(false);
  for (const action of ['stir', 'doira', 'kite'])
    assert.ok(
      all.slice(0, SUMALAK.low).some((s) => s.action === action),
      action,
    );
  assert.ok(all.every((s) => s.look.layers.length <= 4));
  for (const count of Object.values(SUMALAK)) {
    const some = all.slice(0, count);
    const grown = some.filter((s) => !s.look.child);
    for (const c of some.filter((s) => s.look.child))
      assert.ok(
        grown.some((g) => Math.hypot(g.ahead - c.ahead, g.side - c.side) <= 1),
        `${count}: ${c.ahead} ${c.side}`,
      );
  }
  // Nobody stands in somebody else, or in the pot.
  for (const [i, a] of all.entries()) {
    assert.ok(Math.hypot(a.ahead, a.side) > 0.8);
    for (const b of all.slice(i + 1)) assert.ok(Math.hypot(a.ahead - b.ahead, a.side - b.side) > 0.4, `${i}`);
  }
});

test('the paddle goes round inside the pot, once in two seconds', () => {
  for (let t = 0; t < 2; t += 0.1) {
    const { hands, blade } = stirring(t);
    // The cook stands 0.85 m short of the pot's middle; the pot is 0.62 m round.
    assert.ok(Math.hypot(blade[0], blade[2] - 0.85) < 0.5);
    assert.ok(blade[1] < 0.62 && hands[1] > 0.9);
    for (const [i, v] of stirring(t + 2).hands.entries()) assert.ok(Math.abs(v - hands[i]) < 1e-9);
  }
});

test('a kite stays high over the side its flyer faces', () => {
  const hand = new THREE.Vector3(1, 2, 3);
  for (let t = 0; t < 30; t += 1.7) {
    const k = aloft(hand, Math.PI / 2, 0, t);
    assert.ok(k.x - hand.x > 5 && k.y - hand.y > 6);
  }
});

test('the things come and go with the people, and flags hang over Chorsu only near it and never on a weak phone', () => {
  for (const tier of ['low', 'high'] as const) {
    const people = new Set<object>();
    const crowd = {
      add: (look: object, at: { position: THREE.Vector3; yaw: number; action?: string }) => {
        const p = { ...at, speed: 0, motion: { clip: at.action, time: 0 }, look };
        people.add(p);
        return p;
      },
      remove: (p: object) => void people.delete(p),
      clips: new Proxy({}, { get: () => ({ start: 0, frames: 60, speed: 0 }) }),
      seconds: () => 2,
    };
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(NAVRUZ.x, 2, NAVRUZ.z + 30);
    const now = { show: { at: 1 } as { at: number } | undefined };
    const party = startNavruz(scene, crowd as never, camera, {
      tier,
      winter: false,
      show: () => now.show as never,
      floor: () => 0,
    });
    party.update(0.1);
    assert.equal(people.size, SUMALAK[tier]);
    // Pot, paddle, kites, strings; a weak phone's paddle is part of the pot.
    assert.equal(scene.children.length, tier === 'low' ? 3 : 4);
    camera.position.set(-3733, 2, -1600);
    party.update(0.1);
    assert.equal(people.size, 0);
    assert.equal(scene.children.length, tier === 'low' ? 0 : 1);
    now.show = undefined;
    party.update(0.1);
    // Over Chorsu the flags stay while somebody looks at them.
    assert.equal(scene.children.length, tier === 'low' ? 0 : 1);
    camera.rotation.y = Math.PI;
    party.update(0.1);
    assert.equal(scene.children.length, 0);
  }
});

test("flags are not hung before one's eyes", () => {
  const crowd = { add: () => ({}), remove() {}, clips: {}, seconds: () => 2 };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-3733, 2, -1600);
  const now = { show: undefined as { at: number } | undefined };
  const party = startNavruz(scene, crowd as never, camera, {
    tier: 'high',
    winter: false,
    show: () => now.show as never,
    floor: () => 0,
  });
  party.update(20);
  now.show = { at: 600 };
  party.update(0.1);
  assert.equal(scene.children.length, 0);
  camera.rotation.y = Math.PI;
  party.update(0.1);
  assert.equal(scene.children.length, 1);
});
