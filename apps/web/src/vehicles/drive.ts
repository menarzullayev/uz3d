// The player's car: keys and touch, the chase camera, and the driving physics of @uz3d/core.
import { Flag, type TileLogic } from '@uz3d/core';
import type { Input, Level, Prop } from '@uz3d/core/physics';
import { VEHICLES, type VehicleKey, type VehicleSpec } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import { NOON } from '../engine/day.ts';
import type { Ctx } from '../engine/feature.ts';
// For the type of the `wardrobe` service only.
import type {} from '../play/shop.ts';
import type {} from '../scene/index.ts';
import { read, write } from '../ui/settings.ts';
import type { World } from '../world/prototype.ts';
import type { Cars } from './cars.ts';
import { cowlOf, createCockpit } from './cockpit.ts';
import { damageLevel, type Fleet } from './fleet.ts';
import type { Behind } from './mirror.ts';
import { DUSK } from './night.ts';
import { drawSignals } from './signals.ts';
import type { solidCars } from './solid.ts';
import { followTiles } from './tiles.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** Height of the ground at a place, metres; undefined where its tile is not there (yet). */
    ground: (x: number, z: number) => number | undefined;
    player: {
      position: THREE.Vector3;
      yaw: number;
      speed: number;
      car: string;
      /** What the others are told besides the place: pedal and wheel -1..1, and `Flag` bits. */
      gas: number;
      steer: number;
      flags: number;
      /** Whether the motor runs: not while the first scene waits for the hero to get in. */
      engine: boolean;
      /** Out of the car: then `people` moves `position`, `yaw`, `speed` and the camera, and the car stands still. */
      onFoot: boolean;
    };
    /** The cars one may drive, for the menu; there before the physics engine is. */
    garage: {
      list(): { key: VehicleKey; name: string }[];
      current(): VehicleKey;
      /** Nothing changes on foot, while driving, or where the vehicle does not fit. */
      choose(key: VehicleKey): void;
    };
  }
  interface Events {
    'car:changed': string;
  }
}

/** The lamps after a switch is flicked: one indicator at a time; both together are the hazard lights. */
export function flickLamps(lamps: number, lamp: string | undefined): number {
  const turns = Flag.Left | Flag.Right;
  if (lamp === 'lights') return lamps ^ Flag.Lights;
  if (lamp === 'both') return (lamps & turns) === turns ? lamps & ~turns : lamps | turns;
  if (lamp !== 'left' && lamp !== 'right') return lamps;
  const own = lamp === 'left' ? Flag.Left : Flag.Right;
  // a signalled turn also puts the hazard lights out
  return (lamps & ~turns) | ((lamps & turns) === own ? 0 : own);
}

/** The car chosen last, kept in this browser. */
export const CAR_KEY = 'uz3d.car';
/** The first of the wished cars there is (the address's, then the stored one), else the Cobalt: neither is trusted. */
export const firstCar = (cars: object, ...wished: (string | null)[]) =>
  (wished.find((k) => k && Object.hasOwn(cars, k)) ?? 'cobalt') as VehicleKey;

const STEP = 1 / 120;
const PAINT = [0xf3f3f0, 0xb9bec3, 0x17191c, 0x1f3f6e, 0x7b1c22, 0x2f5a45];
const LAMP_KEYS: Record<string, string> = { KeyL: 'lights', KeyQ: 'left', KeyE: 'right', Digit0: 'both' };
const KEYS: Record<string, string> = {
  ArrowUp: 'w',
  ArrowDown: 's',
  ArrowLeft: 'a',
  ArrowRight: 'd',
  KeyW: 'w',
  KeyS: 's',
  KeyA: 'a',
  KeyD: 'd',
  Space: ' ',
};
/** '1': the driver's head takes none of the car's pitch. Set by the menu (team ui). */
const STEADY_KEY = 'uz3d.steady';
const byId = (id: string) => document.getElementById(id)!;

/** The straightest wide street near the centre. */
function startPlace(world: World) {
  let best = { x: 0, z: 0, yaw: 0, score: Number.NEGATIVE_INFINITY };
  for (const { p, width } of world.streets) {
    const far = Math.hypot(p[0], p[1]);
    if (width < 10 || far > 900) continue;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i];
      const dz = p[i + 3] - p[i + 1];
      const l = Math.hypot(dx, dz);
      const score = Math.min(l, 260) - far * 0.12;
      if (score > best.score)
        best = { x: p[i] + (dx / l) * 6, z: p[i + 1] + (dz / l) * 6, yaw: Math.atan2(dx, dz), score };
    }
  }
  return best;
}

/** A car chosen in the menu or with the button, kept for the next time. None is taken before one drives: the first
 * scene's door, hero and camera are set round the car it has. */
export const picker =
  (info: object, phase: () => string, take: (key: VehicleKey) => boolean, keep: (key: VehicleKey) => void) =>
  (next: VehicleKey) => {
    if (phase() !== 'driving' || !Object.hasOwn(info, next) || !take(next)) return false;
    keep(next);
    return true;
  };

export async function startDriving(
  ctx: Ctx,
  world: World,
  fleet: Fleet,
  solid: ReturnType<typeof solidCars>,
  /** Who the driver may see in the mirror. */
  behind: () => readonly Behind[],
  cars: Cars,
  /** Told of the tiles besides the lights. */
  seeTile?: (key: string, x: number, z: number, tile?: TileLogic) => void,
) {
  const { camera, scene, canvas } = ctx.stage;
  const start = startPlace(world);
  const props: Prop[] = [];
  // The streamed city has real ground; its walls come with the logic tiles, not with the world.
  const tiled = ctx.params.get('world') === 'tiles';
  const level: Level = {
    world: tiled ? { outlines: [], trunks: [] } : world,
    terrain: tiled,
    start: { ...start },
    ramp: { x: 1e5, z: 1e5, yaw: 0, w: 5, l: 9, h: 1.5 },
    props,
    traffic: solid.matrices,
    trafficCount: solid.count,
    trafficSize: solid.size,
    trafficIds: solid.ids,
    trafficSpeeds: solid.speeds,
  };
  let kind = firstCar(fleet.info, ctx.params.get('car'), read(CAR_KEY));
  /** Takes another car. Until the physics engine is there it is only remembered. */
  let take = (next: VehicleKey) => {
    kind = next;
    return true;
  };
  /** The first scene still has the car: nobody drives it, and its motor waits for the hero to get in. */
  const phaseNow = () => ctx.find('scene')?.phase ?? 'driving';
  const pick = picker(
    fleet.info,
    phaseNow,
    (next) => take(next),
    (next) => write(CAR_KEY, next),
  );
  ctx.provide('garage', {
    list: () => fleet.kinds.map((k) => ({ key: k as VehicleKey, name: fleet.info[k].name })),
    current: () => kind,
    choose: (key) => void pick(key),
  });
  const built = kind;
  // The physics engine is 4.5 MB: loaded on demand, so that nothing else waits for it.
  const { drivingPhysics } = await import('@uz3d/core/physics');
  const physics = await drivingPhysics(level, built);
  // Lights stand where the streamed city has them; the small first city has none.
  const signals = tiled ? drawSignals(ctx) : undefined;
  const follow = signals
    ? await followTiles(physics, (...tile) => {
        signals.tile(...tile);
        ctx.find('wheels')?.tile(...tile);
        seeTile?.(...tile);
      })
    : undefined;
  if (follow) {
    await follow(start.x, start.z);
    physics.reset();
  }
  let paint = PAINT[0];
  const player = {
    position: new THREE.Vector3(),
    yaw: start.yaw,
    speed: 0,
    car: kind,
    gas: 0,
    steer: 0,
    flags: 0,
    engine: true,
    onFoot: false,
  };
  ctx.provide('player', player);
  ctx.provide('ground', (x, z) => physics.ground(x, z)?.y);
  // Chosen in the menu while the engine was coming; one that does not fit here is not kept for the next time either.
  if (kind !== built && !physics.use(kind)) write(CAR_KEY, (kind = built));
  const choose = () => {
    void fleet.player(kind, paint);
    byId('car').textContent = fleet.info[kind].name;
    player.car = kind;
    ctx.emit('car:changed', kind);
  };
  choose();
  take = (next) => {
    // On foot the car is parked in the street: a bus must not appear where the person stands.
    // Nor is the vehicle swapped while driving: the new one would stand dead.
    // And with a car's nose to a wall there is no room for a bus.
    if (player.onFoot || Math.abs(player.speed) > 1 || !physics.use(next)) return false;
    kind = next;
    choose();
    return true;
  };
  // By daylight, whatever the hour is: `day.mirrors` darkens it for the night.
  const { hour } = ctx.stage.day;
  ctx.stage.day.set(NOON);
  fleet.reflect(scene, start.x, start.z);
  ctx.stage.day.set(hour);

  /** The car, colour and damage the server has been told, so that others see them; empty when the line is new. */
  let told = '',
    toldAt = 0,
    damage = 0;
  const tell = () => {
    const link = ctx.find('link');
    if (link?.state !== 'in') {
      told = '';
      return;
    }
    // On foot the car stands parked with the look it had, and the server refuses a change.
    // Said again now and then: the server drops what is over its limit without a word, and ignores what it knows.
    const look = `${kind} ${paint} ${damage}`;
    if (player.onFoot || (told === look && performance.now() - toldAt < 30_000)) return;
    const model = `${(VEHICLES[kind] as VehicleSpec).bus ? 'bus' : 'car'}-${kind}`;
    if (link.send({ type: 'car', model, paint, damage })) {
      told = look;
      toldAt = performance.now();
    }
  };

  // `?view=2` starts behind the wheel: for pictures and measurements.
  const wanted = Number(ctx.params.get('view'));
  let view = wanted === 1 ? 1 : 0;
  /** The driver's view is offered once its shaders are there, so that switching to it never stops the game. */
  let offered = false,
    age = 0;
  const cockpit = createCockpit(scene, ctx.stage.renderer, ctx.stage.quality.tier === 'low'),
    seat = new THREE.Matrix4();
  let look = start.yaw;
  /** Seconds since the motor started, while the body still shudders. */
  let shudder = 1;
  let rest = 0;
  let placed = false;
  /** Puts the car upright on its wheels at the given place. */
  const place = (p: { x: number; y?: number; z: number; yaw: number }) => {
    // shortcut: the server knows no terrain yet, so on real ground its heights are ignored (a bridge becomes its foot).
    Object.assign(level.start, { x: p.x, y: tiled ? undefined : p.y, z: p.z, yaw: p.yaw });
    physics.reset();
    look = p.yaw;
    placed = false;
  };
  /** Alone: back to the start. With others in the city: upright where it stands, because only the server moves players. */
  const reset = () => {
    if (player.onFoot || phaseNow() !== 'driving') return;
    physics.repair(); // Restart gives a sound car; the server putting it somewhere does not
    const { x, z } = player.position;
    place(ctx.find('link')?.state === 'in' ? { x, z, yaw: player.yaw } : start);
  };
  const button = (id: string, f: () => void) => {
    const e = byId(id);
    e.onclick = () => {
      e.blur(); // otherwise the space bar presses it again instead of braking
      f();
    };
  };
  button('car', () => {
    // The next vehicle that fits here.
    for (let n = 1; n < fleet.kinds.length; n++)
      if (pick(fleet.kinds[(fleet.kinds.indexOf(kind) + n) % fleet.kinds.length] as VehicleKey)) return;
  });
  button('paint', () => {
    if (player.onFoot) return;
    // The free colours, then those bought in the shop.
    const all = [...PAINT, ...(ctx.find('wardrobe')?.paints ?? [])];
    paint = all[(all.indexOf(paint) + 1) % all.length];
    choose();
  });
  button('reset', reset);
  ctx.on('net:place', (p) => {
    if (!p.onFoot) place(p); // otherwise the car stays where it was left
  });

  const keys = new Set<string>();
  /** Headlights and indicators, switched by keys and buttons; the brake lamp follows the pedal. */
  let lamps = 0,
    /** The head lamps go on by themselves the first time it gets dark; after that they are the driver's. */
    switched = false;
  const flick = (lamp: string | undefined) => {
    if (!player.onFoot && phaseNow() === 'driving') lamps = flickLamps(lamps, lamp);
  };
  const nextView = () => {
    view = (view + 1) % (offered ? 3 : 2);
  };
  // Delegated: the buttons of a touch screen are the interface's, and may come later.
  addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    flick(e.target.closest<HTMLElement>('[data-lamp]')?.dataset.lamp);
    const camera = e.target.closest<HTMLElement>('[data-camera]');
    if (!camera) return;
    camera.blur(); // otherwise the space bar presses it again instead of braking
    nextView();
  });
  addEventListener('keydown', (e) => {
    const k = KEYS[e.code];
    // A button reached with Tab is pressed with Space. (Clicked ones give up the focus, so Space brakes again.)
    if (k === ' ' && e.target instanceof Element && e.target.closest('button')) return;
    if (k) {
      keys.add(k);
      e.preventDefault();
    }
    if (e.code === 'KeyR') reset();
    if (e.code === 'KeyC') nextView();
    if (!e.repeat) flick(LAMP_KEYS[e.code]);
  });
  addEventListener('keyup', (e) => keys.delete(KEYS[e.code]));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const e of document.querySelectorAll<HTMLElement>('[data-key]')) {
    const k = e.dataset.key!;
    e.onpointerdown = (ev) => {
      e.setPointerCapture(ev.pointerId);
      keys.add(k);
    };
    e.onpointerup = e.onpointercancel = () => keys.delete(k);
    e.oncontextmenu = (ev) => ev.preventDefault();
  }
  if (ctx.params.has('debug')) Object.assign(window, { uz3dDrive: { keys, physics, player, place } });

  const input: Input = { gas: 0, brake: 0, steer: 0, hand: false };
  let outside = false;
  const eye = new THREE.Vector3();
  const want = new THREE.Vector3();
  const aim = new THREE.Vector3();

  return (dt: number) => {
    tell();
    signals?.update();
    // not by a photographer's or a replay's hour: the lamps would stay on into the day, for everybody
    const filmed = ctx.find('director')?.busy === true;
    if (!switched && !filmed && ctx.stage.day.dark.value > DUSK) {
      switched = true;
      lamps |= Flag.Lights;
    }
    if (player.onFoot) {
      // The bits of the lamps mean a gesture on foot. Only once: from then on `people` writes them.
      if (!outside) player.flags = 0;
      outside = true;
      cockpit.leave(camera);
      fleet.cut();
      // Nothing may push the car: for the server it stands where it was left, and only there one gets in again.
      // The flags of somebody on foot are written by `people`.
      player.gas = player.steer = 0;
      return;
    }
    outside = false;
    const phase = phaseNow(),
      free = phase === 'driving',
      on = free || phase === 'flying';
    if (on && !player.engine) {
      // the motor starts: the lamps with it, and the body shudders for a moment
      lamps |= Flag.Lights;
      shudder = 0;
    }
    player.engine = on;
    input.gas = +(free && keys.has('w'));
    input.brake = +(free && keys.has('s'));
    input.steer = free ? +keys.has('a') - +keys.has('d') : 0;
    input.hand = free && keys.has(' ');
    if (follow) {
      const [cx, , cz] = physics.pose().p;
      void follow(cx, cz);
    }
    for (rest += dt; rest >= STEP; rest -= STEP) physics.step(STEP, input);
    const pose = physics.pose();
    damage = damageLevel(pose.damage);
    ctx.find('wheels')?.harm(pose.damage);
    const [x, y, z] = pose.p;
    const q = pose.q;
    player.gas = input.gas - input.brake;
    player.steer = input.steer;
    player.flags = lamps | (input.brake && pose.speed > 0.5 ? Flag.Brake : 0);
    // a replay draws the car where it was then; everything else knows where it is now
    const drawn = cars.mine(pose, player.flags).pose;
    if (shudder < 1) shudder += dt;
    const [sx, sy, sz] = drawn.p;
    fleet.drive(
      shudder < 1 ? { ...drawn, p: [sx, sy + 0.012 * Math.sin(shudder * 38) * Math.exp(-shudder * 6), sz] } : drawn,
      physics.ride,
    );
    player.position.set(x, y, z);
    player.speed = pose.speed;
    player.yaw = Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] ** 2 + q[1] ** 2));

    look += Math.atan2(Math.sin(player.yaw - look), Math.cos(player.yaw - look)) * (1 - Math.exp(-dt * 4.5));
    // Buses and vans push the camera back and up.
    const { length, height } = fleet.info[kind];
    const long = Math.max(0, length - 4.7);
    const tall = Math.max(0, height - 1.6);
    let fov = 60 + Math.min(Math.abs(pose.speed), 45) * 0.28;
    // Once, when the city around is there: the car is drawn whole and without its roof, both are compiled.
    if (age >= 0 && (age += dt) > 2) {
      age = -1;
      fleet.cut(1);
      const ready = cockpit.prepare(camera, fleet.mesh);
      fleet.cut();
      // should compiling fail, the view is not offered
      void ready.then(() => {
        offered = true;
        if (wanted === 2) view = 2;
      }, console.error);
    }
    // a camera from outside must find the car whole
    if (view === 2 && !filmed && fleet.own(seat)) {
      cockpit.drive(seat, fleet.info[kind], camera, {
        kind,
        hour: ctx.stage.day.hour,
        steer: pose.steer,
        speed: pose.speed,
        dt,
        steady: read(STEADY_KEY) === '1',
        night: ctx.stage.day.dark.value > DUSK,
        behind,
      });
      // The side mirrors stay, a hand above the windscreen's foot.
      fleet.cut(cowlOf(fleet.info[kind]).y + 0.08);
      fov += 8;
      placed = false;
    } else {
      cockpit.hide();
      fleet.cut();
      const back = [6.2 + long * 0.9, 9.5 + long * 0.9][view % 2] + Math.abs(pose.speed) * 0.045;
      const up = [2.3 + tall * 1.3, 4.2 + tall * 1.3][view % 2];
      want.set(x - Math.sin(look) * back, y + up, z - Math.cos(look) * back);
      // Above the ground behind the car, unless the car itself is under it, in a tunnel.
      if (y > (physics.ground(x, z)?.y ?? 0) - 1)
        want.y = Math.max(want.y, (physics.ground(want.x, want.z)?.y ?? 0) + 1);
      else want.y = y + Math.min(up, 2);
      if (!placed) eye.copy(want);
      placed = true;
      eye.lerp(want, 1 - Math.exp(-dt * 14));
      const reach = 5 + long / 2;
      aim.set(x + Math.sin(look) * reach, y + 0.9 + tall * 0.5, z + Math.cos(look) * reach);
      camera.position.copy(eye);
      camera.lookAt(aim);
    }
    if (Math.abs(camera.fov - fov) > 0.2) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    byId('kmh').textContent = String(Math.round(Math.abs(pose.speed) * 3.6));
  };
}
