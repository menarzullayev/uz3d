// The cars of everybody else (other players, parked ones, the server's traffic) and the lamps of all of them.
import { Flag, MAX_SEEN } from '@uz3d/core';
import { isPlate, plateFor } from '@uz3d/core/physics/plates';
import { rideOf, VEHICLES, type VehicleKey, type VehicleSpec } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { createLibrary } from '../landmarks/library.ts';
import type { Remote } from '../net/index.ts';
import type { Cars } from './cars.ts';
import { type Fleet, LampBit } from './fleet.ts';
import type { Behind } from './mirror.ts';
import { createBeams, DUSK, PATCHES } from './night.ts';
import { createRibbons } from './ribbons.ts';
import type { Solid, solidCars } from './solid.ts';

const RED = new THREE.Color(0xff1a12),
  DIM = new THREE.Color(0x7a0d08),
  AMBER = new THREE.Color(0xffa018),
  INSIDE = new THREE.Color(0x6b5f4e),
  INSIDE_LIT = new THREE.Color(0xd9b979),
  POLE = new THREE.Color(0xf2bb05),
  LEAF = new THREE.Color(0x222a33);
/** The floor and the top of a bus's doorway (m), and the seconds its doors take to slide. */
const FLOOR = 0.4,
  TOP = 2.4,
  SLIDE = 0.8,
  BOTH = Flag.Left | Flag.Right;
/** Painted cars this near the eye have their lamps drawn at night, the nearest first. */
const SHOWN = 40;

export function drawOthers(
  ctx: Ctx,
  fleet: Fleet,
  solid: ReturnType<typeof solidCars>,
  /** A replay's cars, drawn instead of the live ones. */
  film?: Pick<Cars, 'shown'>,
  /** Cars only this client has: the first scene's street (scene-street.ts). */
  local?: () => readonly Remote[],
) {
  // Lamps and bus doors: boxes of any size, all in one draw call. Room for eight lamps a car and thirty open buses.
  const boxes = (MAX_SEEN + 1 + SHOWN) * 8 + 30 * 8;
  const lamps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    boxes,
  );
  lamps.frustumCulled = false;
  lamps.count = 0;
  ctx.stage.scene.add(lamps);
  // The small city is flat, while the server's heights are the real ground's: its cars would hang in the air there.
  const flat = ctx.params.get('world') === 'prototype';
  /** Wheel angle and last heading by server id. */
  const turning = new Map<number, { spin: number; yaw: number; steer: number; open: number }>();
  const own = new THREE.Matrix4(),
    offset = new THREE.Matrix4(),
    one = new THREE.Vector3(1, 1, 1),
    up = new THREE.Vector3(0, 1, 0);
  let plated: number | undefined;
  // The welcome may tell the player's own number. `net` starts after this and nothing says when its line is there, but
  // `net:place` is sent from inside the handling of a welcome, before the line's own listeners are called: one added
  // then still hears that very welcome.
  let told: string | undefined,
    listening = false;
  ctx.on('net:place', () => {
    if (listening) return;
    listening = true;
    ctx.use('link').on('welcome', (m) => {
      told = m.plate && isPlate(m.plate) ? m.plate : undefined;
      plated = undefined;
    });
  });
  const beams = createBeams(ctx.stage.scene, ctx.stage.quality.tier !== 'low', (x, z) => ctx.find('ground')?.(x, z));
  let library: ReturnType<typeof createLibrary> | undefined;
  const ribbons = createRibbons(ctx.stage.scene, async (entry) => {
    library ??= createLibrary(ctx.stage.renderer);
    return (await library.load(entry, ctx.stage.quality.tier))[0];
  });
  /** Cars of the traffic with their head lamps on, this frame. */
  const lit: { kind: string; at: THREE.Matrix4; away: number }[] = [];
  const away = (car: THREE.Matrix4) => {
    const e = ctx.stage.camera.position;
    return Math.hypot(car.elements[12] - e.x, car.elements[13] - e.y, car.elements[14] - e.z);
  };

  /** One box on a car: its middle and size in the model's metres. */
  const box = (car: THREE.Matrix4, [x, y, z]: number[], [w, h, l]: number[], color: THREE.Color) => {
    if (lamps.count === boxes) return;
    offset.makeScale(w, h, l).setPosition(x, y, z);
    lamps.setMatrixAt(lamps.count, offset.premultiply(car));
    lamps.setColorAt(lamps.count++, color);
  };

  /** The doors of a bus on its kerb side (its right, -x), `open` from 0 to 1: the way in and two leaves slid aside. */
  const doors = (kind: VehicleKey, car: THREE.Matrix4, open: number, night: boolean) => {
    const side = -fleet.info[kind].width / 2,
      y = (FLOOR + TOP) / 2,
      high = TOP - FLOOR;
    for (const [from, to] of (VEHICLES[kind] as VehicleSpec).doors!) {
      const mid = (from + to) / 2,
        half = (to - from) / 2;
      box(car, [side - 0.01, y, mid], [0.02, high, to - from], night ? INSIDE_LIT : INSIDE);
      box(car, [side - 0.03, y, mid], [0.02, high, 0.06], POLE);
      for (const end of [-1, 1]) box(car, [side - 0.07, y, mid + end * half * (0.5 + open)], [0.04, high, half], LEAF);
    }
  };

  // by the server's clock, so that everybody sees an indicator lit at the same moment
  const blinks = () => Math.floor(ctx.use('now')() / 333) % 2 === 0;
  /** The `LampBit`s of a car's `Flag` bits, for a model whose lamps are its own. */
  const bitsOf = (flags: number) =>
    (flags & Flag.Lights ? LampBit.Tail : 0) |
    (flags & Flag.Brake ? LampBit.Stop : 0) |
    (flags & Flag.Left && blinks() ? LampBit.Left : 0) |
    (flags & Flag.Right && blinks() ? LampBit.Right : 0);

  /** The lit lamps of one car, by the `Flag` bits. */
  const light = (kind: string, car: THREE.Matrix4, flags: number) => {
    const { length, width, height, lamps: drawn } = fleet.info[kind],
      blink = blinks();
    const put = (side: number, end: number, y: number, color: THREE.Color) =>
      box(car, [side * (width / 2 - 0.22), height * y, end * (length / 2 - 0.02)], [0.16, 0.06, 0.04], color);
    for (const side of [1, -1]) {
      // The car looks along +z, so its left is +x.
      if (!drawn && flags & Flag.Brake) put(side, -1, 0.5, RED);
      else if (!drawn && flags & Flag.Lights) put(side, -1, 0.5, DIM);
      if (blink && flags & (side > 0 ? Flag.Left : Flag.Right)) {
        if (!drawn) put(side, -1, 0.42, AMBER);
        put(side, 1, 0.5, AMBER);
      }
    }
  };

  /** The server's cars of the last frame, as the mirror wants them. */
  let around: Behind[] = [];
  /** Matrices for the painted cars near the eye, used again every frame. */
  const pool: THREE.Matrix4[] = [];
  /** The cars a driver may see behind: the server's, or the painted ones near the eye when alone. */
  const cars = (): readonly Behind[] => {
    if (ctx.find('link')?.state === 'in') return around;
    const { matrices, count } = ctx.use('world').cars,
      e = ctx.stage.camera.position,
      night = ctx.stage.day.dark.value > DUSK,
      near: Behind[] = [];
    for (let n = 0; n < count; n++) {
      if (Math.hypot(matrices[n * 16 + 12] - e.x, matrices[n * 16 + 14] - e.z) > 80) continue;
      const { width, height } = fleet.info[fleet.kindOf(n)];
      const at = (pool[near.length] ??= new THREE.Matrix4()).fromArray(matrices, n * 16);
      near.push({ at, width, height, lamps: night });
    }
    return near;
  };

  const update = (dt: number) => {
    lamps.count = 0;
    lit.length = 0;
    const dark = ctx.stage.day.dark.value,
      night = dark > DUSK;
    const player = ctx.find('player'),
      mine = fleet.own(own);
    beams.begin(dark);
    const shown = film?.shown,
      ownFlags = shown?.mine?.flags ?? player?.flags ?? 0;
    if (player && mine && !player.onFoot) light(mine, own, ownFlags);
    fleet.lamps(player && !player.onFoot ? bitsOf(ownFlags) : 0);
    const headlit = !!player && !player.onFoot && !!mine && !!(ownFlags & Flag.Lights);
    beams.lamp(headlit ? own : undefined, mine ? fleet.info[mine].length : 0);
    // Where there is no real light, the player's car has a patch like the others, and it comes first.
    if (headlit && night && ctx.stage.quality.tier === 'low')
      beams.patch(own, fleet.info[mine!].length, fleet.info[mine!].width);
    const link = ctx.find('link');
    // The number the others see on this car: the welcome's, else it follows from the id the server gave.
    if (link?.id !== undefined && link.id !== plated) {
      plated = link.id;
      fleet.plate(told ?? plateFor(plated));
    }
    const list: (Parameters<Fleet['guests']>[0][number] & Behind)[] = [];
    around = list;
    const seen = new Set<number>(),
      hard: Solid[] = [];
    /** The kind a server's car is drawn as and where it stands; nothing for what is not drawn here. */
    const standing = (r: Remote) => {
      // People are drawn by the life feature.
      if (r.flags & Flag.OnFoot || r.look.kind === 'walker') return;
      const kind = r.look.model.replace(/^(car|bus)-/, '');
      if (!Object.hasOwn(VEHICLES, kind) || !fleet.info[kind]) return;
      // Left behind on foot: the server shows it as a parked car, and this client still draws it itself.
      if (
        player?.onFoot &&
        r.look.kind === 'parked' &&
        mine &&
        Math.hypot(r.x - own.elements[12], r.z - own.elements[14]) < 1.5
      )
        return;
      // shortcut: level on a slope, the server sends no pitch; lean them when hills look wrong.
      const car = new THREE.Matrix4().compose(
        new THREE.Vector3(r.x, flat ? 0 : r.y - rideOf(kind as VehicleKey), r.z),
        new THREE.Quaternion().setFromAxisAngle(up, r.yaw),
        one,
      );
      const { width, height, length } = fleet.info[kind];
      const solidBody: Solid = { id: r.id, at: car.elements, half: [width / 2, height, length / 2], speed: r.speed };
      return { kind, car, width, height, solidBody };
    };
    // a replay is looked at, not run into: what one can hit is always what is there now
    if (shown)
      for (const r of link?.others() ?? []) {
        const at = standing(r);
        if (at) hard.push(at.solidBody);
      }
    const street = local?.() ?? [];
    for (const r of shown?.others ?? [...(link?.others() ?? []), ...street]) {
      const at = standing(r);
      if (!at) continue;
      const { kind, car, width, height } = at;
      // one past what can be drawn is not there to be run into
      if (!shown && list.length < MAX_SEEN) hard.push(at.solidBody);
      let wheels = turning.get(r.id);
      if (!wheels) turning.set(r.id, (wheels = { spin: 0, yaw: r.yaw, steer: 0, open: 0 }));
      wheels.spin += (r.speed * dt) / fleet.info[kind].wheelRadius;
      const turned = Math.atan2(Math.sin(r.yaw - wheels.yaw), Math.cos(r.yaw - wheels.yaw));
      wheels.yaw = r.yaw;
      // From how fast the heading changes: the steering angle that drives that curve with a 2.7 m wheel base.
      const steer = Math.abs(r.speed) > 1 && dt > 0 ? Math.atan((2.7 * turned) / (dt * r.speed)) : 0;
      wheels.steer += (Math.max(-0.6, Math.min(0.6, steer)) - wheels.steer) * Math.min(1, dt * 8);
      seen.add(r.id);
      // A number the plate cannot show (another shape, a letter it has not got) would come out as a wrong one.
      const plate = r.look.plate && isPlate(r.look.plate) ? r.look.plate : plateFor(r.id);
      // A traffic bus at a stop says "doors open" with both indicators at once; a player's are hazard lights.
      const stopped =
        r.look.kind === 'traffic' && !!(VEHICLES[kind as VehicleKey] as VehicleSpec).doors && (r.flags & BOTH) === BOTH;
      wheels.open = Math.max(0, Math.min(1, wheels.open + (stopped ? dt : -dt) / SLIDE));
      if (wheels.open) doors(kind as VehicleKey, car, wheels.open, night);
      // The server's traffic has no hand to switch its lamps: they are on by night.
      const flags = (stopped ? r.flags & ~BOTH : r.flags) | (night && r.look.kind === 'traffic' ? Flag.Lights : 0);
      const lamped = !!(flags & Flag.Lights) && r.look.kind !== 'parked';
      const { paint } = r.look,
        { spin, steer: turn } = wheels;
      const { damage } = r.look;
      const bits = bitsOf(flags);
      list.push({ kind, at: car, paint, plate, damage, bits, spin, steer: turn, width, height, lamps: lamped });
      if (r.look.name === 'toy') ribbons.add(kind, car, away(car));
      if (flags) light(kind, car, flags);
      if (night && flags & Flag.Lights && r.look.kind !== 'parked') lit.push({ kind, at: car, away: away(car) });
    }
    for (const id of turning.keys()) if (!seen.has(id)) turning.delete(id);
    if (ctx.find('link')?.state === 'in' || street.length)
      solid.connected(hard, player?.position.x ?? 0, player?.position.z ?? 0);
    else {
      solid.alone();
      // The painted cars are the traffic then.
      if (night) {
        const { matrices, count } = ctx.use('world').cars,
          e = ctx.stage.camera.position;
        // A matrix is made only for the cars that are drawn: the city has far more than are near.
        const near: { n: number; far: number }[] = [];
        for (let n = 0; n < count; n++) {
          const far = Math.hypot(matrices[n * 16 + 12] - e.x, matrices[n * 16 + 14] - e.z);
          if (far < 150) near.push({ n, far });
        }
        for (const { n, far } of near.sort((a, b) => a.far - b.far).slice(0, SHOWN)) {
          const c = { kind: fleet.kindOf(n), at: new THREE.Matrix4().fromArray(matrices, n * 16), away: far };
          light(c.kind, c.at, Flag.Lights);
          lit.push(c);
        }
      }
    }
    // The nearest twenty throw light on the road.
    for (const c of lit.sort((a, b) => a.away - b.away).slice(0, PATCHES - 1))
      beams.patch(c.at, fleet.info[c.kind].length, fleet.info[c.kind].width);
    fleet.guests(list, ctx.stage.camera.position, ctx.stage.quality.far);
    ribbons.flush();
    lamps.instanceMatrix.needsUpdate = true;
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };
  return Object.assign(update, { cars });
}
