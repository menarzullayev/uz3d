// What a moving car throws up and leaves behind: smoke, dust, spray, sparks, marks of its tyres, and how it shakes the
// eye. The player's own car and everybody else's, from what is already known of them: nothing new is sent.
import { Flag, TILE, type TileLogic } from '@uz3d/core';
import { rideOf, VEHICLES, type VehicleKey } from '@uz3d/core/physics/vehicles';
import * as THREE from 'three';
// The services this asks for, for whoever type-checks a part of the app that leads here (pipeline/people).
import type {} from '../engine/effects.ts';
import type { Ctx } from '../engine/feature.ts';
import type {} from '../net/index.ts';
import { onRoad } from '../people/mahalla.ts';
import type { Cars } from './cars.ts';
import type { Fleet } from './fleet.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** Told of the tiles the player's car drives over, for where there is no road under a wheel. */
    wheels: {
      tile(key: string, x: number, z: number, tile?: TileLogic): void;
      /** How crumpled the player's car is now, by side: front, rear, left, right. More than before is a blow or a scrape. */
      harm(damage: readonly number[]): void;
    };
  }
}

/** Effects are drawn for cars this near the eye, m. */
const NEAR = 90;
/** How often a car's way is looked at again, s: from one frame to the next it is too rough. */
const LOOK = 0.12;
/** A mark of a tyre stays so long, and fades over the last of it, s. */
const STAYS = 45,
  FADES = 15;

export interface Motion {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}

/** What a car is doing, from where it was `dt` seconds ago and where it is. */
export function signs(was: Motion, now: Motion, dt: number, braking: boolean) {
  const fast = Math.abs(now.speed),
    gain = (fast - Math.abs(was.speed)) / dt,
    // Speed across the way it faces: its wheels are sliding.
    across = ((now.x - was.x) * Math.cos(now.yaw) - (now.z - was.z) * Math.sin(now.yaw)) / dt,
    // Put somewhere else, not driven there.
    moved = Math.hypot(now.x - was.x, now.z - was.z) < fast * dt * 2 + 4;
  return {
    slide: moved && fast > 5 && Math.abs(across) > 2.5,
    lock: moved && braking && fast > 8 && gain < -6,
    launch: moved && fast > 0.5 && fast < 7 && gain > 3.5,
    hit: moved && Math.abs(was.speed) > 6 && gain < -25,
  };
}

/** Strips of rubber on the road, oldest written over first. */
function skidMarks(scene: THREE.Object3D, most: number) {
  const at = new THREE.BufferAttribute(new Float32Array(most * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage),
    tint = new THREE.BufferAttribute(new Float32Array(most * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage),
    born = new Float32Array(most).fill(-STAYS),
    strong = new Float32Array(most);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', at);
  geometry.setAttribute('color', tint);
  geometry.setIndex(Array.from({ length: most }, (_, i) => [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k)).flat());
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  let next = 0,
    now = 0,
    since = 0;
  return {
    add(from: THREE.Vector3, to: THREE.Vector3, width: number, alpha: number) {
      const l = Math.hypot(to.x - from.x, to.z - from.z) || 1,
        ax = ((to.z - from.z) / l) * (width / 2),
        az = (-(to.x - from.x) / l) * (width / 2),
        i = next * 4;
      at.setXYZ(i, from.x + ax, from.y, from.z + az);
      at.setXYZ(i + 1, from.x - ax, from.y, from.z - az);
      at.setXYZ(i + 2, to.x + ax, to.y, to.z + az);
      at.setXYZ(i + 3, to.x - ax, to.y, to.z - az);
      for (let k = 0; k < 4; k++) tint.setXYZW(i + k, 0.01, 0.01, 0.01, alpha);
      born[next] = now;
      strong[next] = alpha;
      next = (next + 1) % most;
      at.needsUpdate = tint.needsUpdate = true;
      mesh.visible = true;
    },
    step(dt: number) {
      now += dt;
      if (!mesh.visible || (since += dt) < 0.5) return;
      since = 0;
      let any = false;
      for (let n = 0; n < most; n++) {
        const left = Math.max(0, Math.min(1, (born[n] + STAYS - now) / FADES));
        if (left > 0) any = true;
        for (let k = 0; k < 4; k++) tint.setW(n * 4 + k, strong[n] * left);
      }
      tint.needsUpdate = true;
      mesh.visible = any;
    },
  };
}

export function drivingEffects(ctx: Ctx, fleet: Fleet, cars: Pick<Cars, 'shown'>) {
  const fx = ctx.use('fx'),
    particles = ctx.use('particles'),
    { tier } = ctx.stage.quality;
  const marks = skidMarks(ctx.stage.scene, { low: 150, mid: 400, high: 900 }[tier]);
  const thick = fx.look('smoke') === 'b';
  const smoke = particles.kind({
    look: 'smoke',
    life: [2, 3.5],
    // thin puffs that pile up into a curtain behind the car
    size: thick ? [0.9, 2.8] : [0.8, 2.6],
    colour: thick ? 0xaeb4bc : 0xe4e4e4,
    alpha: thick ? 0.24 : 0.2,
    drag: 2.5,
    weight: -0.6,
  });
  const dust = particles.kind({
    look: 'smoke',
    life: [1, 2.2],
    size: [0.6, fx.look('dust') === 'b' ? 2.8 : 2.2],
    // paler than the soil it rises from, or it cannot be seen against it
    colour: 0xe6d6b2,
    alpha: fx.look('dust') === 'b' ? 0.38 : 0.26,
    drag: 2.5,
    weight: -0.15,
  });
  // what a cold motor coughs out as it starts: small and thin, gone in a second
  const exhaust = particles.kind({
    look: 'smoke',
    life: [0.6, 1.2],
    size: [0.07, 0.4],
    colour: 0xc8ccd2,
    alpha: 0.22,
    drag: 2,
    weight: -0.35,
  });
  const white = fx.look('sparks') === 'b';
  const spark = particles.kind({
    look: 'spark',
    life: [0.25, 0.7],
    size: [0.02, 0.01],
    colour: white ? 0xfff0d0 : 0xffc36a,
    end: 0xff5a10,
    alpha: 1,
    // on the weak tier's picture a brighter spark only turns white
    shine: tier === 'low' ? 1 : 14,
    drag: 0.3,
    weight: 9.8,
    stretch: white ? 0.05 : 0.035,
  });
  const drop = particles.kind({
    look: 'drop',
    life: [0.2, 0.5],
    size: [0.012, 0.018],
    colour: 0xcfd8e0,
    alpha: 0.35,
    drag: 0.6,
    weight: 9.8,
    stretch: 0.035,
  });
  const mist = particles.kind({
    look: 'smoke',
    life: [0.7, 1.4],
    size: [0.5, fx.look('spray') === 'b' ? 3 : 2.3],
    // paler than the wet road it hangs over
    colour: 0xdfe6ec,
    alpha: 0.18,
    drag: 1.8,
    weight: 0.4,
  });

  const tiles = new Map<string, { x: number; z: number; roads: TileLogic['roads'] }>();
  let dented: readonly number[] = [0, 0, 0, 0],
    /** The side the player's car has just been struck on, until a frame shows it. */
    struck: number | undefined;
  ctx.provide('wheels', {
    // shortcut: a side crumpled to the full gives no more sparks; then the physics must tell its blows itself.
    harm(damage) {
      const side = damage.findIndex((d, k) => d > dented[k] + 0.002);
      if (side >= 0) struck = side;
      dented = damage;
    },
    tile(key, x, z, tile) {
      if (tile) tiles.set(key, { x, z, roads: tile.roads });
      else tiles.delete(key);
    },
  });
  /** Off the asphalt: no road of the map under this place. Where the map is not there, it is taken for a road. */
  const bare = (x: number, z: number) => {
    let known = false;
    for (const t of tiles.values()) {
      const [px, pz] = [x - t.x, z - t.z];
      if (px < -20 || pz < -20 || px > TILE + 20 || pz > TILE + 20) continue;
      known = true;
      if (t.roads.some((r) => r.kind !== 'track' && onRoad(px, pz, r))) return false;
    }
    return known;
  };

  type State = Motion & {
    wait: number;
    doing: ReturnType<typeof signs>;
    bare: boolean;
    /** Where the rear wheels last left a mark. */
    mark: (THREE.Vector3 | undefined)[];
  };
  const states = new Map<number, State>();
  const matrix = new THREE.Matrix4(),
    wheel = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1),
    turn = new THREE.Quaternion(),
    place = new THREE.Vector3();
  let jolt = 0;

  /** A shower of sparks from a side of a car: front, rear, left, right. */
  const sparks = (at: THREE.Matrix4, kind: string, side: number, speed: number) => {
    if (!fx.on('sparks')) return;
    const e = at.elements,
      { length, width } = fleet.info[kind],
      ahead = [length / 2, -length / 2, 0, 0][side],
      left = [0, 0, width / 2, -width / 2][side];
    spark.emit(
      e[12] + e[8] * ahead + e[0] * left,
      e[13] + 0.5,
      e[14] + e[10] * ahead + e[2] * left,
      e[8] * speed * 0.3,
      2.5,
      e[10] * speed * 0.3,
      5,
      40,
    );
  };

  /**
   * One car for one frame: `at` is where it is drawn, its y on the road. A `tame` one is the traffic's: its driver does
   * not slide, and it stops dead or turns sharply where a real car could not, which would read as smoke and sparks.
   */
  const car = (
    id: number,
    at: THREE.Matrix4,
    kind: string,
    speed: number,
    flags: number,
    dt: number,
    mine: boolean,
    tame = false,
  ) => {
    const e = at.elements,
      now = { x: e[12], z: e[14], yaw: Math.atan2(e[8], e[10]), speed };
    let s = states.get(id);
    if (!s) states.set(id, (s = { ...now, wait: 0, doing: signs(now, now, 1, false), bare: false, mark: [] }));
    s.wait += dt;
    if (s.wait >= LOOK) {
      if (!tame) s.doing = signs(s, now, s.wait, !!(flags & Flag.Brake));
      s.bare = Math.abs(speed) > 3 && fx.on('dust') && ctx.stage.day.ground.wet < 0.3 && bare(now.x, now.z);
      Object.assign(s, now, { wait: 0 });
      // The player's own car says where it is struck; another is seen to stop as no brakes could stop it.
      if (s.doing.hit && !mine) sparks(at, kind, 0, speed);
    }
    if (mine && struck !== undefined) {
      sparks(at, kind, struck, speed);
      jolt = 1;
      struck = undefined;
    }
    const { slide, lock, launch } = s.doing,
      rubber = slide || lock || launch,
      water = ctx.stage.day.ground.wet > 0.3,
      spraying = water && Math.abs(speed) > 7 && fx.on('spray');
    if (!rubber && !spraying && !s.bare) {
      s.mark.length = 0;
      return;
    }
    const { length, width } = fleet.info[kind],
      [vx, vz] = [e[8] * speed, e[10] * speed];
    for (const side of [0, 1]) {
      const across = (side ? -1 : 1) * width * 0.42,
        back = -length * 0.32;
      wheel.set(e[12] + e[8] * back + e[0] * across, e[13] + 0.06, e[14] + e[10] * back + e[2] * across);
      const { x, y, z } = wheel;
      // Rubber leaves neither marks nor smoke on bare ground or through water.
      if (rubber && !s.bare && !water) {
        if (fx.on('smoke')) smoke.emit(x, y + 0.1, z, vx * 0.2, 0.6, vz * 0.2, 0.9, 60 * dt);
        const from = s.mark[side];
        if (!from || from.distanceTo(wheel) > 3) s.mark[side] = wheel.clone().setY(e[13] + 0.02);
        else if (from.distanceTo(wheel) > 0.35) {
          const to = wheel.clone().setY(e[13] + 0.02),
            wide = fx.look('skids') === 'b';
          if (fx.on('skids')) marks.add(from, to, wide ? 0.3 : 0.2, wide ? 0.42 : 0.55);
          s.mark[side] = to;
        }
      } else s.mark[side] = undefined;
      if (s.bare)
        dust.emit(
          x - e[8] * 0.7,
          y + 0.3,
          z - e[10] * 0.7,
          vx * 0.15,
          1,
          vz * 0.15,
          1.4,
          Math.min(12, Math.abs(speed)) * dt * 3.5,
        );
      if (spraying) {
        const hard = Math.min(1, (Math.abs(speed) - 7) / 15),
          // the traffic's cars, many of them, throw up less
          much = hard * (tame ? 0.5 : 1),
          out = (side ? -1 : 1) * (2 + 3 * hard);
        drop.emit(x, y, z, vx * 0.55, 1.5 + 2 * hard, vz * 0.55, 1.2, 40 * much * dt);
        // the sheet thrown off to the side
        drop.emit(x, y, z, vx * 0.6 + e[0] * out, 1 + 1.5 * hard, vz * 0.6 + e[2] * out, 1, 60 * much * dt);
        // the tail of mist behind, the taller the faster
        mist.emit(x - e[8] * 0.6, y + 0.3, z - e[10] * 0.6, vx * 0.3, 1 + 2.2 * hard, vz * 0.3, 0.9, 30 * much * dt);
      }
    }
  };

  /** Whether the motor ran a frame ago: a start puffs smoke from the tail pipe. */
  let ran = true;
  return (dt: number) => {
    marks.step(dt);
    if (dt <= 0) return;
    const { camera } = ctx.stage,
      player = ctx.find('player'),
      seen = new Set<number>();
    const mine = player && !player.onFoot ? fleet.own(matrix) : undefined;
    // A clip of the last seconds plays other cars in place of the live ones: they smoke and splash as they did.
    const { shown } = cars,
      own = shown?.mine ? { speed: shown.mine.pose.speed, flags: shown.mine.flags } : player;
    const speed = mine ? Math.abs(own!.speed) : 0;
    if (mine) {
      seen.add(-1);
      car(-1, matrix, mine, own!.speed, own!.flags, dt, true);
    }
    const on = player?.engine !== false;
    if (mine && on && !ran && fx.on('smoke')) {
      const { width, length } = fleet.info[mine],
        pipe = place.set(-width / 2 + 0.45, 0.32, -length / 2 - 0.05).applyMatrix4(matrix),
        back = matrix.elements;
      exhaust.emit(pipe.x, pipe.y, pipe.z, -back[8] * 1.1, 0.15, -back[10] * 1.1, 0.25, 7);
    }
    ran = on;
    for (const r of shown?.others ?? ctx.find('link')?.others() ?? []) {
      if (r.flags & Flag.OnFoot || r.look.kind === 'walker' || r.look.kind === 'parked') continue;
      const kind = r.look.model.replace(/^(car|bus)-/, '');
      if (!Object.hasOwn(VEHICLES, kind) || !fleet.info[kind]) continue;
      if (Math.hypot(r.x - camera.position.x, r.z - camera.position.z) > NEAR) continue;
      seen.add(r.id);
      place.set(r.x, r.y - rideOf(kind as VehicleKey), r.z);
      matrix.compose(place, turn.setFromAxisAngle(up, r.yaw), one);
      car(r.id, matrix, kind, r.speed, r.flags, dt, false, r.look.kind === 'traffic');
    }
    for (const id of states.keys()) if (!seen.has(id)) states.delete(id);

    // The eye: a blow throws it about for a moment, great speed makes it tremble and the edges run.
    jolt *= Math.exp(-dt * 5);
    const tremble = fx.on('shake') ? jolt * 0.22 + Math.max(0, speed - 25) * 0.0006 : 0;
    if (tremble > 0.001) {
      camera.position.x += (Math.random() - 0.5) * tremble;
      camera.position.y += (Math.random() - 0.5) * tremble;
      camera.position.z += (Math.random() - 0.5) * tremble;
    }
    ctx.stage.rush = fx.on('blur') && tier !== 'low' ? Math.max(0, Math.min(1, (speed - 22) / 25)) : 0;
  };
}
