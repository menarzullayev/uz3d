// Getting out and in as the game wires it: the camera, the car's keys, the `player` service, the server moving the car.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { guestLook, isWinter } from '../../../apps/web/src/people/looks.ts';
import { startOnFoot } from '../../../apps/web/src/people/onfoot.ts';

// Just enough of a browser. Listeners fire in the order they were added, so the car's is added after ours.
const buttons = new Map(
  ['car', 'paint', 'reset'].map((id) => {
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

function game(outlines: number[][] = [], places: unknown[] = []) {
  /** `ui` has started. */
  const ui = { up: true };
  const target = new EventTarget();
  /** The buttons made by the feature, and whether a window is open over the game. */
  const made: { label?: string }[] = [];
  const window = { open: false };
  Object.assign(globalThis, {
    addEventListener: target.addEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    KeyboardEvent: Key,
    document: {
      createElement: () => {
        const b = {
          label: '',
          style: {} as { opacity?: string; cssText?: string },
          blur() {},
          setAttribute: (_: string, value: string) => void (b.label = value),
        };
        made.push(b);
        return b;
      },
      querySelector: () => (window.open ? {} : null),
      getElementById: (id: string) => buttons.get(id) ?? null,
      addEventListener() {},
    },
  });
  const camera = new THREE.PerspectiveCamera();
  const player = { position: new THREE.Vector3(), yaw: 0, speed: 0, car: 'cobalt', onFoot: false, flags: 0 };
  /** One parked car of the city, not there until a test says so. */
  const cars = { matrices: new Float32Array(16), count: 0, size: new Float32Array([0.87, 1.5, 2.24]) };
  const services: Record<string, unknown> = {
    player,
    world: { outlines, trunks: [], cars },
    fleet: { info: { cobalt: { width: 1.74, length: 4.47 } }, size: new Float32Array([0.87, 1.5, 2.24]) },
    // What one walks into: here the painted car, the one car there is.
    solidCars: cars,
  };
  const events = new Map<string, (place?: object) => void>();
  /** What the feature has told the others. */
  const sent: unknown[] = [];
  /** The line to the server, not there until a test says so. */
  const line: { link?: object } = {};
  const ctx = {
    emit: (name: string, value: unknown) => void sent.push([name, value]),
    stage: { camera },
    params: new URLSearchParams(),
    use: (name: string) => services[name],
    find: (name: string) =>
      name === 'i18n' && ui.up ? { t: (key: string) => key } : name === 'link' ? line.link : undefined,
    on: (name: string, f: (place?: object) => void) => void events.set(name, f),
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
  const update = startOnFoot(ctx as never, crowd as never, undefined, undefined, places as never);
  const carKeys = new Set<string>();
  // The real car pays no attention to G.
  target.addEventListener('keydown', (e) => void ((e as Key).code !== 'KeyG' && carKeys.add((e as Key).code)));
  target.addEventListener('keyup', (e) => void carKeys.delete((e as Key).code));
  const press = (code: string, type = 'keydown') => void target.dispatchEvent(new Key(type, { code }));
  /** The driving feature writes the camera every frame, then ours runs. */
  const play = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      camera.position.set(0, 2.3, -6.2);
      update(1 / 60);
    }
  };
  const send = (e: Event) => void target.dispatchEvent(e);
  return { camera, player, people, carKeys, cars, press, send, play, events, made, window, ui, sent, line };
}

test('K changes clothes on foot and not in the car', () => {
  const g = game();
  g.press('KeyK');
  assert.equal(g.people.size, 0);
  g.press('KeyG');
  g.play(1);
  const worn = () => JSON.stringify(([...g.people][0] as { look?: unknown }).look);
  const before = worn();
  g.press('KeyK');
  assert.equal(g.people.size, 1);
  assert.notEqual(worn(), before);
});

test('whoever gets out wears the set of the number the server has given by then, also when it moved nobody', () => {
  const g = game();
  g.line.link = { id: 3, state: 'in', on() {}, others: () => [] };
  g.press('KeyG');
  const { look } = [...g.people][0] as unknown as { look: unknown };
  assert.deepEqual(look, guestLook(3, isWinter(Date.now())));
});

test('on foot `player` is the person, the camera follows, and the car keeps its place', () => {
  const g = game();
  g.press('KeyG');
  assert.equal(g.player.onFoot, true);
  g.play(1);
  g.press('KeyW');
  g.play(6);
  const [me] = g.people;
  assert.ok(me.position.z > 7, `walked ${me.position.z}`);
  assert.deepEqual(g.player.position.toArray(), me.position.toArray());
  assert.ok(g.camera.position.distanceTo(me.position) < 5, `camera ${g.camera.position.z}`);
  assert.ok([...buttons.values()].every((b) => b.off));
});

test('somebody on foot walks into the solid cars, not through them', () => {
  const g = game();
  // A car across the way, 4 m ahead: the server's, or a painted one; the walker is not told which.
  g.cars.count = 1;
  g.cars.matrices.set([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 4, 1]);
  g.cars.size.set([0.9, 1.5, 3]);
  g.press('KeyG');
  g.play(1);
  g.press('KeyW');
  g.play(6);
  const [me] = g.people;
  assert.ok(me.position.z > 1 && me.position.z < 3.2, `walked ${me.position.z}`);
});

test('getting in puts `player` back into the car', () => {
  const g = game();
  g.press('KeyG');
  g.play(1);
  g.press('KeyG');
  assert.equal(g.player.onFoot, true, 'still getting in');
  g.play(1);
  assert.equal(g.player.onFoot, false);
  assert.deepEqual(g.player.position.toArray(), [0, 0, 0]);
  assert.equal(g.people.size, 0);
  assert.ok([...buttons.values()].every((b) => !b.off));
});

test('the door takes a moment, and typing is not a command', () => {
  const g = game();
  g.press('KeyG');
  g.play(1);
  g.press('KeyG');
  g.play(0.6);
  g.press('KeyG');
  assert.equal(g.people.size, 0, 'just sat down');
  g.play(1.2);
  const typed = new Key('keydown', { code: 'KeyG' });
  Object.defineProperty(typed, 'target', { value: { closest: () => ({}) } });
  g.send(typed);
  assert.equal(g.people.size, 0);
  g.press('KeyG');
  assert.equal(g.people.size, 1);
});

test('no getting out into a wall or out of a moving car', () => {
  const walled = game([[0.9, -5, 0.9, 5]]);
  walled.press('KeyG');
  assert.equal(walled.people.size, 0);
  const moving = game();
  moving.player.speed = 3;
  moving.press('KeyG');
  assert.equal(moving.people.size, 0);
  assert.equal(moving.player.onFoot, false);
});

test('the server decides: moved by car one sits, placed on foot one stands there', () => {
  const g = game();
  g.press('KeyG');
  g.play(1);
  g.events.get('net:place')?.({ x: 5, y: 0, z: 5, yaw: 0, onFoot: false });
  assert.equal(g.people.size, 0);
  assert.equal(g.player.onFoot, false);
  // Sitting in the car, told to be on foot (the server has not let us in yet).
  g.events.get('net:place')?.({ x: 3, y: 0, z: 4, yaw: 1, onFoot: true });
  assert.equal(g.people.size, 1);
  assert.equal(g.player.onFoot, true);
  assert.deepEqual(g.player.position.toArray(), [3, 0, 4]);
  g.events.get('net:place')?.({ x: 8, y: 0, z: 9, yaw: 0, onFoot: true });
  g.play(0.1);
  assert.equal(g.people.size, 1);
  assert.deepEqual([g.player.position.x, g.player.position.z], [8, 9]);
});

test('the buttons have names that follow what they do', () => {
  const g = game();
  assert.deepEqual(
    g.made.slice(0, 2).map((b) => b.label),
    ['foot.leave', 'foot.clothes'],
  );
  g.press('KeyG');
  g.play(1);
  assert.equal(g.made[0].label, 'foot.enter');
});

test('while a window is open the keys are its own', () => {
  const g = game();
  g.window.open = true;
  g.press('KeyG');
  assert.equal(g.people.size, 0);
  g.window.open = false;
  g.press('KeyG');
  g.play(1);
  g.window.open = true;
  const space = new Key('keydown', { code: 'Space' });
  g.send(space);
  assert.equal(space.defaultPrevented, false, 'Space still presses the focused button');
});

test('the buttons get their names also when `ui` starts after the people', () => {
  const g = game();
  for (const b of g.made) b.label = '';
  g.ui.up = false;
  g.events.get('ready')!();
  assert.deepEqual(
    g.made.slice(0, 2).map((b) => b.label),
    ['', ''],
  );
  g.ui.up = true;
  g.events.get('ready')!();
  assert.deepEqual(
    g.made.slice(0, 2).map((b) => b.label),
    ['foot.leave', 'foot.clothes'],
  );
});

test('N goes in at a door and out again; inside there is no car to get into', () => {
  const room = {
    code: 'room',
    name: { uz: 'Xona', ru: 'Комната', en: 'Room' },
    doors: [{ street: { x: 1.6, z: 0, yaw: 0 }, inside: { x: 0, y: -8, z: 0, yaw: 0 } }],
    decks: [-5, -8, -5, 5, -8, -5, 5, -8, 5, -5, -8, -5, 5, -8, 5, -5, -8, 5],
    walls: [{ y: [-9, -5], outline: [-5, -5, 5, -5, 5, 5, -5, 5] }],
  };
  const g = game([], [room]);
  const button = g.made[3] as { hidden?: boolean; textContent?: string };
  g.press('KeyG');
  g.play(2);
  assert.equal(button.hidden, false);
  assert.match(button.textContent!, /foot\.goIn: Xona/);
  g.press('KeyN');
  g.play(0.1);
  assert.equal(g.player.position.y, -8);
  assert.deepEqual(g.sent, [['place:change', 'room']]);
  assert.ok(Math.abs(g.player.position.z - 1.2) < 0.01, `a step into the room: ${g.player.position.z}`);
  const veil = g.made.at(-1) as { style?: { opacity?: string } };
  assert.ok(Number(veil.style!.opacity) > 0.5, `dark as one steps through: ${veil.style!.opacity}`);
  g.play(0.5);
  assert.equal(veil.style!.opacity, '0');
  // The camera is in the room too, at once.
  assert.ok(g.camera.position.y < -5 && Math.abs(g.camera.position.z) < 5, `${g.camera.position.toArray()}`);
  assert.match(button.textContent!, /foot\.goOut/);
  g.press('KeyG');
  g.play(1);
  assert.equal(g.people.size, 1);
  g.press('Digit3');
  g.press('KeyN');
  assert.equal(g.player.flags, 0, 'a door ends a gesture');
  g.press('KeyN');
  g.play(0.1);
  g.press('KeyW');
  g.play(6);
  g.press('KeyW', 'keyup');
  assert.ok(g.player.position.z > 4 && g.player.position.z < 4.8, `${g.player.position.z}`);
  assert.equal(button.hidden, true);
  // Backed flat against a wall, the head is still in the picture.
  g.events.get('net:place')!({ x: 0, y: -8, z: -4.7, yaw: 0, onFoot: true });
  g.play(1);
  g.camera.updateMatrixWorld();
  const head = new THREE.Vector3(0, -8 + 1.65, -4.7).project(g.camera);
  assert.ok(Math.abs(head.x) < 1 && Math.abs(head.y) < 1 && head.z < 1, `${head.toArray()}`);
  // The server puts the player back by the door: still inside.
  g.events.get('net:place')!({ onFoot: true, x: 0, y: -8, z: 0, yaw: 0 } as never);
  g.press('KeyN');
  g.play(0.1);
  assert.ok(Math.abs(g.player.position.y - 0.12) < 0.01, `${g.player.position.y}`);
  assert.equal(g.player.position.x, 1.6);
  assert.equal(button.hidden, false);
  // On a bridge over the door there is no way in.
  g.events.get('net:place')!({ onFoot: true, x: 1.6, y: 4, z: 0, yaw: 0 } as never);
  assert.equal(button.hidden, true);
  // A car has stopped right on the door meanwhile: one still gets out, beside it.
  g.events.get('net:place')!({ onFoot: true, x: 0, y: -8, z: 0, yaw: 0 } as never);
  g.cars.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1.6, 0, 0, 1]);
  g.cars.count = 1;
  g.press('KeyN');
  g.play(0.5);
  assert.equal(g.player.position.y, 0.12);
  assert.ok(Math.abs(g.player.position.x - 1.6) > 1.16, `${g.player.position.x}`);
});

test("on foot the flags are the person's: none of the car's lamps, and the air while jumping", () => {
  const g = game();
  // Lamps and an indicator left on by the drive.
  g.player.flags = 4 | 8;
  g.press('KeyG');
  g.play(2);
  assert.equal(g.player.flags, 0);
  g.press('Space');
  g.play(0.2);
  assert.equal(g.player.flags, 64);
  g.press('Space', 'keyup');
  g.play(2);
  assert.equal(g.player.flags, 0);
});

test('keys 1 to 4 make gestures, which others are told of; walking off or getting in ends them', () => {
  const g = game();
  const [me] = [() => [...g.people][0] as unknown as { action?: string }];
  g.press('KeyG');
  g.play(2);
  g.press('Digit4');
  assert.deepEqual([me().action, g.player.flags], ['dance', 4]);
  g.press('Digit4');
  assert.deepEqual([me().action, g.player.flags], [undefined, 0]);
  g.press('Digit3');
  g.press('KeyA');
  g.play(0.5);
  g.press('KeyA', 'keyup');
  assert.deepEqual([me().action, g.player.flags], ['rest', 3], 'turning round is not walking off');
  g.press('KeyW');
  g.play(0.2);
  g.press('KeyW', 'keyup');
  assert.deepEqual([me().action, g.player.flags], [undefined, 0]);
  g.play(2);
  // The crowd takes the action back when the bow is done.
  g.press('Digit2');
  me().action = undefined;
  g.play(0.1);
  assert.equal(g.player.flags, 0);
  g.press('Digit4');
  g.press('Space');
  g.play(0.2);
  g.press('Space', 'keyup');
  g.play(2);
  assert.deepEqual([me().action, g.player.flags], [undefined, 0], 'a jump ends it');
  g.press('Digit1');
  g.press('KeyG');
  g.play(0.1);
  assert.equal(g.player.flags, 0);
});

test('one who sits on the ground gets up before getting into the car', () => {
  const g = game();
  g.press('KeyG');
  g.play(2);
  g.press('Digit3');
  g.press('KeyG');
  g.play(0.8);
  assert.equal(g.people.size, 1, 'still getting up');
  g.play(0.5);
  assert.equal(g.people.size, 0);
});

test("the walls of a place's entrance stop a walker in the street", () => {
  const room = {
    code: 'room',
    name: { uz: 'Xona', ru: 'Комната', en: 'Room' },
    doors: [
      {
        street: { x: 9, z: 0, yaw: 0, walls: [{ y: [0, 3], outline: [-3, 3, 3, 3, 3, 3.2, -3, 3.2] }] },
        inside: { x: 9, y: -8, z: 0, yaw: 0 },
      },
    ],
    decks: [],
    walls: [],
  };
  const g = game([], [room]);
  g.press('KeyG');
  g.play(2);
  g.press('KeyW');
  g.play(6);
  assert.ok(g.player.position.z > 2 && g.player.position.z < 2.8, `${g.player.position.z}`);
});
