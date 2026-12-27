// Getting out of the car and walking: G (or the button at the top), W A S D, Shift runs, space jumps, N goes in or
// out at the door of a place one can enter, 1 to 4 make gestures.
import { Flag, Gesture } from '@uz3d/core';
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
import type { Ground } from './ground.ts';
import { type Kind, lookFor, WARDROBE, winterAt } from './looks.ts';
import { GESTURES } from './motion.ts';
import { doorAt, type Place, placeAt, REACH, solidsOf } from './places.ts';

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

declare module '../engine/feature.ts' {
  interface Events {
    /** The person went into a place (its code) or out of it (undefined). */
    'place:change': string | undefined;
  }
}

/** The button's picture, by the number of the gesture. */
const PICTURES = ['👋', '👋', '🙏', '🧘', '💃'];

export function startOnFoot(
  ctx: Ctx,
  crowd: Crowd,
  ground?: Ground,
  /** Whatever else one may walk into round a place. */
  furniture?: (near: (b: Box) => void, x: number, z: number) => void,
  places: Place[] = [],
  /** Whether children play near a place: no gesture is made there. */
  children?: (x: number, z: number) => boolean,
) {
  const { camera } = ctx.stage;
  const player = ctx.use('player');
  const world = ctx.use('world');
  const fleet = ctx.use('fleet');
  const cars = ctx.use('solidCars');
  const winter = winterAt(ctx.params.get('season'), Date.now());
  // What was worn last time, or what suits the season. ?me=worker wins over both.
  const asked = (ctx.params.get('me') ?? read(LOOK_KEY)) as Kind | null;
  let kind: Kind = asked && WARDROBE.includes(asked) ? asked : winter ? 'man-winter' : 'man';
  let look = lookFor(1, kind, winter);

  /** The car where it was left: meanwhile the `player` service is the person. */
  const car = { x: 0, y: 0, z: 0, yaw: 0 };
  const halfWidth = () => fleet.info[player.car].width / 2;
  const own = (): Box => ({ ...car, halfWidth: halfWidth(), halfLength: fleet.info[player.car].length / 2 });
  // The streamed city brings its ground and walls tile by tile; the prototype is flat and whole.
  // shortcut: the walls of the entrances stand at every height, until a place has a bridge over its door.
  const porches = city(
    places.flatMap((p) => p.doors.flatMap((d) => d.street.walls ?? [])).map((wall) => wall.outline),
    [],
    () => {},
  );
  const solid = (boxes: Parameters<typeof city>[2]) => {
    const streets = ground?.solids(boxes) ?? city(world.outlines, world.trunks, boxes);
    return {
      floor: streets.floor,
      push: (x: number, z: number, radius: number) => porches.push(...streets.push(x, z, radius), radius),
    };
  };
  /** Without the cars: for the door and the camera. */
  const walls = solid(() => {});
  const solids = solid((near, x, z) => {
    near(own());
    furniture?.(near, x, z);
    const { matrices, count, size } = cars;
    for (let i = 0; i < count; i++) {
      const m = i * 16;
      if (Math.abs(matrices[m + 12] - x) > 8 || Math.abs(matrices[m + 14] - z) > 8) continue;
      near({
        x: matrices[m + 12],
        z: matrices[m + 14],
        yaw: Math.atan2(matrices[m + 8], matrices[m + 10]),
        halfWidth: size[i * 3],
        halfLength: size[i * 3 + 2],
      });
    }
  });

  let state: 'car' | 'leaving' | 'foot' | 'entering' = 'car';
  let me: Person | undefined;
  let w = walker(0, 0, 0, 0);
  /** Seconds until the person is out of the car or in it. */
  let wait = 0;
  /** The server takes one door a second: getting out right after getting in would leave the car at the wrong place. */
  let shut = 0;
  const held = new Set<keyof Keys>();
  /** The place one is inside of, with its own floor and walls instead of the city's. */
  let inside: { place: Place; solids: ReturnType<typeof solidsOf> } | undefined;
  /** Whoever makes sound or draws the street hears when it gets far. */
  function setInside(next: typeof inside) {
    if (next?.place.code !== inside?.place.code) ctx.emit('place:change', next?.place.code);
    inside = next;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '🚶';
  document.getElementById('top')?.append(button);
  const clothes = document.createElement('button');
  clothes.type = 'button';
  clothes.textContent = '👕';
  clothes.hidden = true;
  document.getElementById('top')?.append(clothes);
  // shortcut: one button steps through the gestures (keys 1 to 4 pick one); a row of four when touch players ask.
  const wave = document.createElement('button');
  wave.type = 'button';
  wave.textContent = PICTURES[0];
  wave.hidden = true;
  document.getElementById('top')?.append(wave);
  // Not typed by `ui`'s own declaration: it brings .tsx along, which the pipeline's tests do not compile.
  const say = (key: string) => (ctx.find('i18n' as never) as { t(key: string): string } | undefined)?.t(key);
  /** The buttons are pictures: this is what a screen reader says. */
  const name = (b: HTMLButtonElement, key: string) => {
    const text = say(key);
    if (text) b.setAttribute('aria-label', text);
  };
  const names = () => {
    name(button, state === 'car' || state === 'entering' ? 'foot.leave' : 'foot.enter');
    name(clothes, 'foot.clothes');
    name(wave, 'foot.gesture');
  };
  names();
  // `ui` may start after us, and not every page has it: asked again once everything has started.
  ctx.on('ready', names);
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

  /** Shown at a door: says where it leads. */
  const enter = document.createElement('button');
  enter.type = 'button';
  enter.hidden = true;
  document.getElementById('top')?.append(enter);
  let at: ReturnType<typeof doorAt>;
  /** The protocol's number of what the person is doing, 0 for nothing. */
  let gesture = 0;
  function gesticulate(next: number) {
    if (state !== 'foot' || !me || (next && !w.grounded)) return;
    if (next && children?.(player.position.x, player.position.z)) return;
    gesture = next;
    me.action = GESTURES[next];
    wave.textContent = PICTURES[next];
    report();
  }
  wave.onclick = () => {
    gesticulate((gesture + 1) % GESTURES.length);
    wave.blur();
  };
  /** The camera goes straight to its next place, not through the ground on the way. */
  let cut = false;
  // A short dark moment at a door hides the jump from one side to the other.
  const veil = document.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;opacity:0';
  document.body?.append(veil);
  let dark = 0;
  let shown = '';
  function offer() {
    at = state === 'foot' && w.grounded ? doorAt(places, inside?.place, w.x, w.y, w.z) : undefined;
    // Not from a bridge over the door.
    if (at && !inside && Math.abs(w.y - solids.floor(at.door.street.x, at.door.street.z)) > REACH) at = undefined;
    const lang = (ctx.find('lang' as never) as keyof Place['name'] | undefined) ?? 'uz';
    const text = !at
      ? ''
      : inside
        ? `🚪 ${say('foot.goOut') ?? ''}`
        : `🚪 ${say('foot.goIn') ?? ''}: ${at.place.name[lang]}`;
    if (text === shown) return;
    shown = text;
    enter.textContent = text;
    enter.hidden = !text;
  }
  function pass() {
    offer();
    if (!at) return;
    const { place, door } = at;
    gesticulate(0);
    if (inside) {
      setInside(undefined);
      const { x, z, yaw } = door.street;
      w = walker(x, solids.floor(x, z), z, yaw);
    } else {
      const { x, y, z, yaw } = door.inside;
      const solids = solidsOf(place, y);
      setInside({ place, solids });
      w = walker(x, y, z, yaw);
      // A step or two in, so that the camera has room behind; the way out stays within reach (REACH).
      for (let d = 0.2; d <= 1.2; d += 0.2) {
        const [px, pz] = [x + Math.sin(yaw) * d, z + Math.cos(yaw) * d];
        const [qx, qz] = solids.push(px, pz, 0.3);
        if (Math.hypot(qx - px, qz - pz) > 0.01) break;
        [w.x, w.z] = [px, pz];
      }
    }
    cut = true;
    dark = 1;
    report();
    offer();
    enter.blur();
  }
  enter.onclick = pass;

  /** The buttons that would change or move the car are off while nobody is in it. */
  function show() {
    offer();
    const sitting = state === 'car' || state === 'entering';
    button.textContent = sitting ? '🚶' : '🚗';
    name(button, sitting ? 'foot.leave' : 'foot.enter');
    clothes.hidden = state === 'car';
    wave.hidden = state === 'car';
    // Whatever was being done is over once the person gets out, gets in or is moved.
    gesture = 0;
    wave.textContent = PICTURES[0];
    for (const id of ['car', 'paint', 'reset'])
      document.getElementById(id)?.toggleAttribute('disabled', state !== 'car');
  }
  const eye = new THREE.Vector3();
  const aim = new THREE.Vector3();
  /** Where the driving camera stands and looks, so that the way out of the car and back has no jump. */
  const behind = (out: THREE.Vector3) =>
    out.set(car.x - Math.sin(car.yaw) * 6.2, car.y + 2.3, car.z - Math.cos(car.yaw) * 6.2);
  const ahead = (out: THREE.Vector3) =>
    out.set(car.x + Math.sin(car.yaw) * 5, car.y + 0.9, car.z + Math.cos(car.yaw) * 5);

  /** The car stays here; from now on the `player` service is the person. */
  function leave() {
    Object.assign(car, { x: player.position.x, y: player.position.y, z: player.position.z, yaw: player.yaw });
    player.onFoot = true;
    eye.copy(camera.position);
    ahead(aim);
  }
  function seat() {
    if (me) crowd.remove(me);
    me = undefined;
    setInside(undefined);
    state = 'car';
    held.clear();
    player.position.set(car.x, car.y, car.z);
    player.yaw = car.yaw;
    player.speed = 0;
    player.onFoot = false;
    shut = 1.1;
    show();
  }
  /** The person as everybody else is told of them. */
  function report() {
    player.position.set(w.x, w.y, w.z);
    player.yaw = w.yaw;
    player.speed = w.pace;
    // The car's lamps are still in there from the drive, and on foot those bits mean a gesture.
    player.flags = (w.grounded ? 0 : Flag.Air) | gesture;
  }
  // The server's word: with `onFoot` the place is the person's, without it the car's (and drive.ts puts it there).
  ctx.on('net:place', (place) => {
    if (!place.onFoot) {
      if (state !== 'car') seat();
      return;
    }
    if (state === 'car') leave();
    w = walker(place.x, place.y, place.z, place.yaw);
    const found = placeAt(places, place.x, place.y, place.z);
    setInside(found && { place: found, solids: solidsOf(found, place.y) });
    if (me) me.action = undefined;
    else me = crowd.add(look, { position: new THREE.Vector3(w.x, w.y, w.z), yaw: w.yaw });
    state = 'foot';
    report();
    show();
  });

  function toggle() {
    if (state === 'car') {
      if (shut > 0 || Math.abs(player.speed) > 0.5) return; // nobody gets out of a moving car
      const spot = doorSpot(player.position.x, player.position.z, player.yaw, halfWidth());
      if (!reachable(walls, player.position.x, player.position.z, spot)) return; // a wall or a tree at the door
      leave();
      w = walker(spot.x, solids.floor(spot.x, spot.z, player.position.y), spot.z, spot.yaw);
      // Added seated, then told to get up.
      me = crowd.add(look, { position: new THREE.Vector3(w.x, w.y, w.z), yaw: w.yaw, action: 'drive' });
      me.action = undefined;
      wait = crowd.seconds(look.body, 'getout');
      state = 'leaving';
      report();
    } else if (state === 'foot' && me && w.grounded && !inside) {
      const spot = doorSpot(car.x, car.z, car.yaw, halfWidth());
      // Not from under the bridge the car stands on, or from the bridge over it.
      if (Math.hypot(w.x - spot.x, w.z - spot.z) > 2.5 || Math.abs(w.y - car.y) > 2) return;
      Object.assign(w, { x: spot.x, z: spot.z, yaw: spot.yaw, speed: 0, pace: 0 });
      me.action = 'drive';
      // One who sits on the ground gets up first.
      wait = crowd.seconds(look.body, 'getin') + (gesture === Gesture.Sit ? crowd.seconds(look.body, 'riseground') : 0);
      state = 'entering';
      report();
    }
    show();
    button.blur();
  }
  button.onclick = toggle;

  // drive.ts hears the same keys and pads, and pays no attention to them while `player.onFoot`.
  addEventListener('keydown', (e) => {
    // Typing in the map search is not walking.
    if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable]')) return;
    // A window that is open has the keys to itself: Space presses its buttons.
    if (document.querySelector('dialog[open]')) return;
    if (e.code === 'KeyG' && !e.repeat) toggle();
    if (e.code === 'KeyK' && !e.repeat) change();
    if (e.code === 'KeyN' && !e.repeat) pass();
    const digit = /^Digit([1-4])$/.exec(e.code);
    // The same again stops it.
    if (digit && !e.repeat) gesticulate(Number(digit[1]) === gesture ? 0 : Number(digit[1]));
    if (state !== 'car' && e.code in KEYS) {
      held.add(KEYS[e.code]);
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => held.delete(KEYS[e.code]));
  addEventListener('blur', () => held.clear());
  const pad = (e: Event) => PADS[(e.target as Element).closest?.('[data-key]')?.getAttribute('data-key') ?? ''];
  document.addEventListener('pointerdown', (e) => {
    const key = pad(e);
    if (state === 'car' || !key) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    held.add(key);
  });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, (e) => held.delete(pad(e)));

  const want = new THREE.Vector3();
  const gaze = new THREE.Vector3();
  const frame = (dt: number) => {
    shut -= dt;
    if (dark > 0) {
      dark = Math.max(0, dark - dt / 0.4);
      veil.style.opacity = String(dark);
    }
    if (state === 'car' || !me) return;
    if (state === 'foot') {
      const keys = Object.fromEntries(Object.values(KEYS).map((k) => [k, held.has(k)])) as unknown as Keys;
      walk(w, keys, inside?.solids ?? solids, dt);
      // Walking off ends it, and so does the end of the bow.
      const beside = gesture && children?.(player.position.x, player.position.z);
      if (gesture && (keys.forward || keys.back || keys.jump || !me.action || beside)) gesticulate(0);
    } else if ((wait -= dt) <= 0) {
      if (state === 'entering') return seat();
      state = 'foot';
    }
    me.position.set(w.x, w.y, w.z);
    me.yaw = w.yaw;
    me.speed = w.pace;
    me.airborne = !w.grounded;
    report();
    offer();

    if (state === 'entering') {
      behind(want);
      ahead(gaze);
    } else {
      /** How much closer than 2 m the wall behind has pushed the camera. */
      let cramped = 0;
      if (inside) {
        // Back from the person as far as the first wall: the camera stays in the place.
        let [x, z] = [w.x, w.z];
        for (let d = 0.25; d <= 4; d += 0.25) {
          const [px, pz] = [w.x - Math.sin(w.look) * d, w.z - Math.cos(w.look) * d];
          const [qx, qz] = inside.solids.push(px, pz, 0.2);
          if (Math.hypot(qx - px, qz - pz) > 0.01) break;
          [x, z] = [px, pz];
        }
        // A wall close behind: higher up, looking down at the person.
        cramped = Math.max(0, 2 - Math.hypot(x - w.x, z - w.z));
        const high = w.y + 2.1 + cramped * 0.4;
        // Over the stairs behind, not under them.
        const stair = inside.solids.highest(x, z, w.y + 2.1);
        want.set(x, Number.isFinite(stair) ? Math.max(high, stair + 1) : high, z);
      } else {
        const [x, z] = walls.push(w.x - Math.sin(w.look) * 4, w.z - Math.cos(w.look) * 4, 0.3);
        // Not inside the hill behind.
        want.set(x, Math.max(w.y + 2.1, solids.floor(x, z, w.y) + 1), z);
      }
      const reach = 1 - cramped * 0.3;
      gaze.set(w.x + Math.sin(w.look) * reach, w.y + 1.25, w.z + Math.cos(w.look) * reach);
    }
    const near = cut ? 1 : 1 - Math.exp(-dt * 10);
    cut = false;
    camera.position.copy(eye.lerp(want, near));
    camera.lookAt(aim.lerp(gaze, near));
  };
  /** The player's own car while they are out of it. */
  return Object.assign(frame, { parked: () => (state === 'car' ? undefined : { ...own(), y: car.y }) });
}
