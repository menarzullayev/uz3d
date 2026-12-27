// The rules for children that the player's own figure keeps: no gesture beside them, and never a child's look.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGround, type Ground } from '../../src/people/ground.ts';
import type { Look } from '../../src/people/looks.ts';
import { startOnFoot } from '../../src/people/onfoot.ts';

/** The player out of the car, with just enough of a page round them. */
function onFoot(params: string, children: () => boolean, ground?: Ground) {
  const keys: Record<string, (e: object) => void> = {};
  const element = () => ({ style: {}, setAttribute() {}, toggleAttribute() {}, append() {}, blur() {} });
  Object.assign(globalThis, {
    addEventListener: (type: string, f: (e: object) => void) => {
      keys[type] = f;
    },
    document: {
      createElement: element,
      getElementById: () => null,
      querySelector: () => null,
      addEventListener() {},
      body: { append() {} },
    },
  });
  const player = { position: new THREE.Vector3(), yaw: 0, speed: 0, car: 'car', onFoot: false, flags: 0 };
  const services: Record<string, object> = {
    player,
    world: { outlines: [], trunks: [] },
    fleet: { info: { car: { width: 1.7, length: 4.4 } } },
    solidCars: { matrices: new Float32Array(0), count: 0, size: new Float32Array(0) },
  };
  const on: Record<string, (e: object) => void> = {};
  const ctx = {
    stage: { camera: new THREE.PerspectiveCamera() },
    params: new URLSearchParams(params),
    use: (name: string) => services[name],
    find: () => undefined,
    on: (name: string, f: (e: object) => void) => {
      on[name] = f;
    },
    emit() {},
  };
  const me: { look?: Look; action?: string } = {};
  const crowd = {
    add: (look: Look) => Object.assign(me, { look, position: new THREE.Vector3() }),
    remove() {},
    seconds: () => 1,
  };
  const frame = startOnFoot(ctx as never, crowd as never, ground, undefined, [], children);
  // With ground of its own the player stays in the car.
  if (!ground) on['net:place']({ x: 0, y: 0, z: 0, yaw: 0, onFoot: true });
  const press = (code: string) => keys.keydown({ code, repeat: false, target: null, preventDefault() {} });
  return { me, player, frame, press };
}

test('no gesture is started beside children, and one already going ends', () => {
  let near = true;
  const { me, player, frame, press } = onFoot('', () => near);
  press('Digit4');
  assert.deepEqual([me.action, player.flags], [undefined, 0]);
  near = false;
  press('Digit4');
  frame(1 / 60);
  assert.equal(me.action, 'dance');
  assert.notEqual(player.flags, 0);
  near = true;
  frame(1 / 60);
  assert.deepEqual([me.action, player.flags], [undefined, 0]);
});

test('nobody is a child: not by the address, not by the clothes button', () => {
  for (const asked of ['boy', 'girl']) {
    const { me, press } = onFoot(`me=${asked}`, () => false);
    assert.ok(me.look && !me.look.child, asked);
    for (let i = 0; i < 30; i++) {
      press('KeyK');
      assert.ok(!me.look.child);
    }
  }
});

test('nobody gets out of a car into a river, but onto dry ground', () => {
  for (const [from, out] of [
    [0.9, false],
    [5, true],
  ] as const) {
    const ground = createGround();
    const river = [from, -50, from + 10, -50, from + 10, 50, from, 50];
    ground.add('t', 0, 0, { heights: new Array(289).fill(0), buildings: [], posts: [], roads: [], water: [river] });
    const { me, press } = onFoot('', () => false, ground);
    press('KeyG');
    assert.equal(me.look !== undefined, out, `${from}`);
  }
});
