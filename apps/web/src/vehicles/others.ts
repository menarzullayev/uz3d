// The cars of everybody else (other players, parked ones, the server's traffic) and the lamps of all of them.
import { Flag, MAX_SEEN } from '@uz3d/core';
import { isPlate, plateFor } from '@uz3d/core/physics/plates';
import { rideOf, VEHICLES, type VehicleKey } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import type { Fleet } from './fleet.ts';
import type { Solid, solidCars } from './solid.ts';

const RED = new THREE.Color(0xff1a12),
  DIM = new THREE.Color(0x7a0d08),
  AMBER = new THREE.Color(0xffa018),
  WARM = new THREE.Color(0xfff2c8);

export function drawOthers(ctx: Ctx, fleet: Fleet, solid: ReturnType<typeof solidCars>) {
  const lamps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 0.06, 0.04),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    (MAX_SEEN + 1) * 8,
  );
  lamps.frustumCulled = false;
  lamps.count = 0;
  ctx.stage.scene.add(lamps);
  // The small city is flat, while the server's heights are the real ground's: its cars would hang in the air there.
  const flat = ctx.params.get('world') === 'prototype';
  /** Wheel angle and last heading by server id. */
  const turning = new Map<number, { spin: number; yaw: number; steer: number }>();
  const own = new THREE.Matrix4(),
    offset = new THREE.Matrix4(),
    one = new THREE.Vector3(1, 1, 1),
    up = new THREE.Vector3(0, 1, 0);
  let time = 0,
    plated: number | undefined;

  /** The lit lamps of one car, by the `Flag` bits. */
  const light = (kind: string, car: THREE.Matrix4, flags: number) => {
    const { length, width, height } = fleet.info[kind],
      blink = Math.floor(time * 3) % 2 === 0;
    const put = (side: number, end: number, y: number, color: THREE.Color) => {
      offset.makeTranslation(side * (width / 2 - 0.22), height * y, end * (length / 2 - 0.02));
      lamps.setMatrixAt(lamps.count, offset.premultiply(car));
      lamps.setColorAt(lamps.count++, color);
    };
    for (const side of [1, -1]) {
      // The car looks along +z, so its left is +x.
      if (flags & Flag.Brake) put(side, -1, 0.5, RED);
      else if (flags & Flag.Lights) put(side, -1, 0.5, DIM);
      if (flags & Flag.Lights) put(side, 1, 0.42, WARM);
      if (blink && flags & (side > 0 ? Flag.Left : Flag.Right)) {
        put(side, -1, 0.42, AMBER);
        put(side, 1, 0.5, AMBER);
      }
    }
  };

  return (dt: number) => {
    time += dt;
    lamps.count = 0;
    const player = ctx.find('player'),
      mine = fleet.own(own);
    if (player && mine && !player.onFoot) light(mine, own, player.flags);
    const link = ctx.find('link');
    // The number the others see on this car: it follows from the id the server gave.
    if (link?.id !== undefined && link.id !== plated) {
      plated = link.id;
      fleet.plate(plateFor(plated));
    }
    const list: Parameters<Fleet['guests']>[0][number][] = [];
    const seen = new Set<number>(),
      hard: Solid[] = [];
    for (const r of link?.others() ?? []) {
      // People are drawn by the life feature.
      if (r.flags & Flag.OnFoot || r.look.kind === 'walker') continue;
      const kind = r.look.model.replace(/^(car|bus)-/, '');
      if (!Object.hasOwn(VEHICLES, kind) || !fleet.info[kind]) continue;
      // Left behind on foot: the server shows it as a parked car, and this client still draws it itself.
      if (
        player?.onFoot &&
        r.look.kind === 'parked' &&
        mine &&
        Math.hypot(r.x - own.elements[12], r.z - own.elements[14]) < 1.5
      )
        continue;
      let wheels = turning.get(r.id);
      if (!wheels) turning.set(r.id, (wheels = { spin: 0, yaw: r.yaw, steer: 0 }));
      wheels.spin += (r.speed * dt) / fleet.info[kind].wheelRadius;
      const turned = Math.atan2(Math.sin(r.yaw - wheels.yaw), Math.cos(r.yaw - wheels.yaw));
      wheels.yaw = r.yaw;
      // From how fast the heading changes: the steering angle that drives that curve with a 2.7 m wheel base.
      const steer = Math.abs(r.speed) > 1 && dt > 0 ? Math.atan((2.7 * turned) / (dt * r.speed)) : 0;
      wheels.steer += (Math.max(-0.6, Math.min(0.6, steer)) - wheels.steer) * Math.min(1, dt * 8);
      seen.add(r.id);
      // shortcut: level on a slope, the server sends no pitch; lean them when hills look wrong.
      const car = new THREE.Matrix4().compose(
        new THREE.Vector3(r.x, flat ? 0 : r.y - rideOf(kind as VehicleKey), r.z),
        new THREE.Quaternion().setFromAxisAngle(up, r.yaw),
        one,
      );
      // A number the plate cannot show (another shape, a letter it has not got) would come out as a wrong one.
      const plate = r.look.plate && isPlate(r.look.plate) ? r.look.plate : plateFor(r.id);
      const { width, height, length } = fleet.info[kind];
      hard.push({ id: r.id, at: car.elements, half: [width / 2, height, length / 2], speed: r.speed });
      list.push({ kind, at: car, paint: r.look.paint, plate, spin: wheels.spin, steer: wheels.steer });
      if (r.flags) light(kind, car, r.flags);
    }
    for (const id of turning.keys()) if (!seen.has(id)) turning.delete(id);
    if (ctx.find('link')?.state === 'in') solid.connected(hard, player?.position.x ?? 0, player?.position.z ?? 0);
    else solid.alone();
    fleet.guests(list, ctx.stage.camera.position, ctx.stage.quality.far);
    lamps.instanceMatrix.needsUpdate = true;
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  };
}
