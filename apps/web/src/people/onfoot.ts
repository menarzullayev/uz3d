// Getting out of the car and walking: F (or the button at the top), W A S D, Shift runs, space jumps.
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Crowd, Person } from './crowd.ts';
import { type Box, city, doorSpot, type Keys, walk, walker } from './foot.ts';
import { type Kind, lookFor } from './looks.ts';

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

export function startOnFoot(ctx: Ctx, crowd: Crowd) {
  const { camera } = ctx.stage;
  const player = ctx.use('player');
  const world = ctx.use('world');
  const fleet = ctx.use('fleet');
  const look = lookFor(1, (ctx.params.get('me') as Kind | null) ?? 'man');

  /** The player's car where it stands now; the driving feature reports it every frame. */
  const car = { x: 0, z: 0, yaw: 0 };
  const own = (): Box => ({
    ...car,
    halfWidth: fleet.info[player.car].width / 2,
    halfLength: fleet.info[player.car].length / 2,
  });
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

  function toggle() {
    if (state === 'car') {
      if (Math.abs(player.speed) > 0.5) return; // nobody gets out of a moving car
      const spot = doorSpot(player.position.x, player.position.z, player.yaw);
      Object.assign(car, { x: player.position.x, z: player.position.z, yaw: player.yaw });
      w = walker(spot.x, solids.floor(spot.x, spot.z), spot.z, spot.yaw);
      // Added seated, then told to get up.
      me = crowd.add(look, { position: new THREE.Vector3(w.x, w.y, w.z), yaw: w.yaw, action: 'drive' });
      me.action = undefined;
      wait = crowd.seconds(look.body, 'getout');
      state = 'leaving';
    } else if (state === 'foot' && me && w.grounded) {
      const spot = doorSpot(car.x, car.z, car.yaw);
      if (Math.hypot(w.x - spot.x, w.z - spot.z) > 2.5) return;
      Object.assign(w, { x: spot.x, z: spot.z, yaw: spot.yaw, speed: 0, pace: 0 });
      me.action = 'drive';
      wait = crowd.seconds(look.body, 'getin');
      state = 'entering';
    }
    button.textContent = state === 'entering' ? '🚶' : '🚗';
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
      if (state === 'entering') {
        crowd.remove(me);
        me = undefined;
        state = 'car';
        return;
      }
      state = 'foot';
    }
    me.position.set(w.x, w.y, w.z);
    me.yaw = w.yaw;
    me.speed = w.pace;
    me.airborne = !w.grounded;
    player.position.set(w.x, w.y, w.z);
    player.yaw = w.yaw;
    player.speed = w.pace;

    const [x, z] = solids.push(w.x - Math.sin(w.look) * 4, w.z - Math.cos(w.look) * 4, 0.3);
    camera.position.lerp(want.set(x, w.y + 2.1, z), 1 - Math.exp(-dt * 10));
    camera.lookAt(w.x + Math.sin(w.look), w.y + 1.25, w.z + Math.cos(w.look));
  };
}
