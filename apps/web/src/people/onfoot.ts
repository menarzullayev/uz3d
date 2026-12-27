// Getting out of the car and walking: F (or the button at the top), W A S D, Shift runs, space jumps.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
// The services and events used here are declared by these.
import type {} from '../net/index.ts';
import { read, write } from '../ui/settings.ts';
import type {} from '../vehicles/drive.ts';
import type {} from '../vehicles/index.ts';
import type {} from '../world/index.ts';
import type { Crowd, Person } from './crowd.ts';
import { type Box, city, doorSpot, type Keys, reachable, walk, walker } from './foot.ts';
import { type Kind, lookFor, WARDROBE, winterAt } from './looks.ts';

const KEYS: Record<string, keyof Keys> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'forward',
  ArrowDown: 'back',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ShiftLeft: 'run',
  ShiftRight: 'run',
  Space: 'jump',
};
/** The touch buttons of the car, by their data-key. */
const PADS: Record<string, keyof Keys> = { w: 'forward', s: 'back', a: 'left', d: 'right', ' ': 'jump' };

const LOOK_KEY = 'uz3d.look';

export function startOnFoot(ctx: Ctx, crowd: Crowd) {
  const { camera } = ctx.stage;
  const player = ctx.use('player');
  const world = ctx.use('world');
  const fleet = ctx.use('fleet');
  const winter = winterAt(ctx.params.get('season'), Date.now());
  // What was worn last time, or what suits the season. ?me=worker wins over both.
  const asked = (ctx.params.get('me') ?? read(LOOK_KEY)) as Kind | null;
  let kind: Kind = asked && WARDROBE.includes(asked) ? asked : winter ? 'man-winter' : 'man';
  let look = lookFor(1, kind, winter);

  /**
   * The player's car where it stands now. The `player` service stays the car also while its driver walks:
   * the server only knows cars, so others see it parked, and Reset keeps meaning the car.
   */
  const car = { x: 0, z: 0, yaw: 0 };
  const halfWidth = () => fleet.info[player.car].width / 2;
  const own = (): Box => ({ ...car, halfWidth: halfWidth(), halfLength: fleet.info[player.car].length / 2 });
  /** Without the cars: for the door and the camera. */
  const walls = city(world.outlines, world.trunks, () => {});
  const solids = city(world.outlines, world.trunks, (near, x, z) => {
    near(own());
    const { matrices, count } = world.cars;
    for (let i = 0; i < count; i++) {
      const m = i * 16;
      if (Math.abs(matrices[m + 12] - x) > 8 || Math.abs(matrices[m + 14] - z) > 8) continue;
      near({
        x: matrices[m + 12],
        z: matrices[m + 14],
        yaw: Math.atan2(matrices[m + 8], matrices[m + 10]),
        halfWidth: fleet.size[i * 3],
        halfLength: fleet.size[i * 3 + 2],
      });
    }
  });

  let state: 'car' | 'leaving' | 'foot' | 'entering' = 'car';
  let me: Person | undefined;
  let w = walker(0, 0, 0, 0);
  /** Seconds until the person is out of the car or in it. */
  let wait = 0;
  const held = new Set<keyof Keys>();

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '🚶';
  document.getElementById('top')?.append(button);
  // shortcut: pictures only, the button gets a name for screen readers when `packages/i18n` has a key for it.
  const clothes = document.createElement('button');
  clothes.type = 'button';
  clothes.textContent = '👕';
  clothes.hidden = true;
  document.getElementById('top')?.append(clothes);
  function change() {
    if (state !== 'foot' || !me) return;
    kind = WARDROBE[(WARDROBE.indexOf(kind) + 1) % WARDROBE.length];
    write(LOOK_KEY, kind);
    look = lookFor(1, kind, winter);
    crowd.remove(me);
    me = crowd.add(look, { position: me.position, yaw: me.yaw, speed: me.speed });
  }
  clothes.onclick = () => {
    change();
    clothes.blur();
  };

  /** The buttons that would move or change the car are off while nobody is in it. */
  function show() {
    button.textContent = state === 'car' || state === 'entering' ? '🚶' : '🚗';
    clothes.hidden = state === 'car';
    for (const id of ['car', 'reset']) document.getElementById(id)?.toggleAttribute('disabled', state !== 'car');
  }
  /** The driving feature hears these as if the keys had been pressed. */
  const tell = (type: 'keydown' | 'keyup', code: string) => dispatchEvent(new KeyboardEvent(type, { code }));
  function seat() {
    if (me) crowd.remove(me);
    me = undefined;
    state = 'car';
    held.clear();
    tell('keyup', 'Space');
    show();
  }
  // Put somewhere else by the server: the car goes, and its driver with it.
  ctx.on('net:place', () => {
    if (state !== 'car') seat();
  });

  const eye = new THREE.Vector3();
  function toggle() {
    if (state === 'car') {
      if (Math.abs(player.speed) > 0.5) return; // nobody gets out of a moving car
      Object.assign(car, { x: player.position.x, z: player.position.z, yaw: player.yaw });
      const spot = doorSpot(car.x, car.z, car.yaw, halfWidth());
      if (!reachable(walls, car.x, car.z, spot)) return; // a wall or a tree at the door
      // What is held no longer drives, and the handbrake stays on until somebody is back.
      for (const code of Object.keys(KEYS)) tell('keyup', code);
      tell('keydown', 'Space');
      eye.copy(camera.position);
      w = walker(spot.x, solids.floor(spot.x, spot.z), spot.z, spot.yaw);
      // Added seated, then told to get up.
      me = crowd.add(look, { position: new THREE.Vector3(w.x, w.y, w.z), yaw: w.yaw, action: 'drive' });
      me.action = undefined;
      wait = crowd.seconds(look.body, 'getout');
      state = 'leaving';
    } else if (state === 'foot' && me && w.grounded) {
      const spot = doorSpot(car.x, car.z, car.yaw, halfWidth());
      if (Math.hypot(w.x - spot.x, w.z - spot.z) > 2.5) return;
      Object.assign(w, { x: spot.x, z: spot.z, yaw: spot.yaw, speed: 0, pace: 0 });
      me.action = 'drive';
      wait = crowd.seconds(look.body, 'getin');
      state = 'entering';
    }
    show();
    button.blur();
  }
  button.onclick = toggle;

  // Heard before the car hears it: on foot the keys and pads move the person, not the car.
  // shortcut: listens ahead of vehicles/drive.ts; give `player` an `onFoot` flag when team car offers one.
  const first = { capture: true };
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'KeyF' && !e.repeat) toggle();
      if (e.code === 'KeyV' && !e.repeat) change();
      if (state === 'car' || !(e.code in KEYS || e.code === 'KeyR')) return;
      if (e.code in KEYS) held.add(KEYS[e.code]);
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    first,
  );
  addEventListener('keyup', (e) => held.delete(KEYS[e.code]), first);
  addEventListener('blur', () => held.clear());
  const pad = (e: Event) => PADS[(e.target as Element).closest?.('[data-key]')?.getAttribute('data-key') ?? ''];
  document.addEventListener(
    'pointerdown',
    (e) => {
      const key = pad(e);
      if (state === 'car' || !key) return;
      (e.target as Element).setPointerCapture(e.pointerId);
      held.add(key);
      e.stopPropagation();
    },
    first,
  );
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, (e) => held.delete(pad(e)), first);

  const want = new THREE.Vector3();
  return (dt: number) => {
    if (state === 'car' || !me) return;
    Object.assign(car, { x: player.position.x, z: player.position.z, yaw: player.yaw });
    if (state === 'foot') {
      const keys = Object.fromEntries(Object.values(KEYS).map((k) => [k, held.has(k)])) as unknown as Keys;
      walk(w, keys, solids, dt);
    } else if ((wait -= dt) <= 0) {
      if (state === 'entering') return seat();
      state = 'foot';
    }
    me.position.set(w.x, w.y, w.z);
    me.yaw = w.yaw;
    me.speed = w.pace;
    me.airborne = !w.grounded;

    // The driving feature has just put the camera behind the car: getting in, ours goes back there.
    if (state === 'entering') want.copy(camera.position);
    else {
      const [x, z] = walls.push(w.x - Math.sin(w.look) * 4, w.z - Math.cos(w.look) * 4, 0.3);
      want.set(x, w.y + 2.1, z);
    }
    camera.position.copy(eye.lerp(want, 1 - Math.exp(-dt * 10)));
    camera.lookAt(w.x + Math.sin(w.look), w.y + 1.25, w.z + Math.cos(w.look));
  };
}
