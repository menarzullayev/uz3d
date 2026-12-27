// Getting out and in as the game wires it: the camera, the car's keys, the `player` service, the server moving the car.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { startOnFoot } from '../../../apps/web/src/people/onfoot.ts';

// Just enough of a browser. Listeners fire in the order they were added, so the car's is added after ours.
const buttons = new Map(
  ['car', 'reset'].map((id) => {
    const b = { off: false, toggleAttribute: (_: string, on: boolean) => void (b.off = on) };
    return [id, b];
  }),
);
class Key extends Event {
  code: string;
  repeat = false;
  constructor(type: string, o: { code: string }) {
    super(type, { cancelable: true });
    this.code = o.code;
  }
}

function game(outlines: number[][] = []) {
  const target = new EventTarget();
  Object.assign(globalThis, {
    addEventListener: target.addEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    KeyboardEvent: Key,
    document: {
      createElement: () => ({ blur() {} }),
      getElementById: (id: string) => buttons.get(id) ?? null,
      addEventListener() {},
    },
  });
  const camera = new THREE.PerspectiveCamera();
  const player = { position: new THREE.Vector3(), yaw: 0, speed: 0, car: 'cobalt' };
  const services: Record<string, unknown> = {
    player,
    world: { outlines, trunks: [], cars: { matrices: new Float32Array(0), count: 0 } },
    fleet: { info: { cobalt: { width: 1.74, length: 4.47 } }, size: new Float32Array(0) },
  };
  const events = new Map<string, () => void>();
  const ctx = {
    stage: { camera },
    params: new URLSearchParams(),
    use: (name: string) => services[name],
    on: (name: string, f: () => void) => void events.set(name, f),
  };
  const people = new Set<{ position: THREE.Vector3 }>();
  const crowd = {
    add: (look: unknown, p: { position: THREE.Vector3 }) => {
      people.add(Object.assign(p, { look }));
      return p;
    },
    remove: (p: { position: THREE.Vector3 }) => void people.delete(p),
    seconds: () => 0.5,
  };
  const update = startOnFoot(ctx as never, crowd as never);
  const carKeys = new Set<string>();
  // The real car pays no attention to F.
  target.addEventListener('keydown', (e) => void ((e as Key).code !== 'KeyF' && carKeys.add((e as Key).code)));
  target.addEventListener('keyup', (e) => void carKeys.delete((e as Key).code));
  const press = (code: string, type = 'keydown') => void target.dispatchEvent(new Key(type, { code }));
  /** The driving feature writes the camera every frame, then ours runs. */
  const play = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      camera.position.set(0, 2.3, -6.2);
      update(1 / 60);
    }
  };
  return { camera, player, people, carKeys, press, play, events };
}

test('V changes clothes on foot and not in the car', () => {
  const g = game();
  g.press('KeyV');
  assert.equal(g.people.size, 0);
  g.press('KeyF');
  g.play(1);
  const worn = () => JSON.stringify(([...g.people][0] as { look?: unknown }).look);
  const before = worn();
  g.press('KeyV');
  assert.equal(g.people.size, 1);
  assert.notEqual(worn(), before);
});

test('on foot the camera goes with the person while `player` stays the car', () => {
  const g = game();
  g.press('KeyF');
  g.play(1);
  g.press('KeyW');
  g.play(6);
  const [me] = g.people;
  assert.ok(me.position.z > 7, `walked ${me.position.z}`);
  assert.ok(g.camera.position.distanceTo(me.position) < 5, `camera ${g.camera.position.z}`);
  assert.deepEqual(g.player.position.toArray(), [0, 0, 0]);
  assert.ok([...buttons.values()].every((b) => b.off));
});

test('getting out lets go of the car and pulls the handbrake; getting in releases it', () => {
  const g = game();
  g.press('KeyW');
  g.press('KeyF');
  assert.deepEqual([...g.carKeys], ['Space']);
  g.play(1);
  g.press('KeyS');
  assert.deepEqual([...g.carKeys], ['Space'], 'keys on foot do not reach the car');
  g.press('KeyS', 'keyup');
  g.press('KeyF');
  g.play(1);
  assert.equal(g.people.size, 0);
  assert.deepEqual([...g.carKeys], []);
  assert.ok([...buttons.values()].every((b) => !b.off));
});

test('no getting out into a wall or out of a moving car', () => {
  const walled = game([[0.9, -5, 0.9, 5]]);
  walled.press('KeyF');
  assert.equal(walled.people.size, 0);
  const moving = game();
  moving.player.speed = 3;
  moving.press('KeyF');
  assert.equal(moving.people.size, 0);
});

test('when the server moves the car its driver goes with it', () => {
  const g = game();
  g.press('KeyF');
  g.play(1);
  g.events.get('net:place')?.();
  assert.equal(g.people.size, 0);
  g.press('KeyW');
  assert.ok(g.carKeys.has('KeyW'), 'the keys drive again');
});
