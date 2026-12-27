// Traffic lights of the loaded tiles. Which colour shows follows from the server's clock, the same as for its traffic.
import type { TileLogic } from '@uz3d/core';
import { colour, type Junction, junctions, type SignalRoad, walk } from '@uz3d/core/physics/signals';
import { LIFT } from '@uz3d/core/physics/terrain';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';

export type LightTile = Pick<TileLogic, 'roads' | 'signals'>;
/** A pole beside a road, facing who drives in with heading `yaw`. */
export interface Head {
  j: Junction;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Where the poles stand: at the right-hand kerb of every road that leads through a light into its junction. */
export function heads(tiles: Iterable<{ x: number; z: number; tile: LightTile }>): Head[] {
  const roads: (SignalRoad & { y: number[]; width: number })[] = [],
    marked = new Set<string>();
  for (const { x, z, tile } of tiles) {
    for (const r of tile.roads) roads.push({ ...r, line: r.line.map((v, i) => v + (i % 2 ? z : x)) });
    for (const id of tile.signals) marked.add(id);
  }
  const lights = junctions(roads, marked),
    out: Head[] = [],
    done = new Set<string>();
  for (const { nodes, line, y, width, lanes } of roads) {
    const n = y.length;
    for (const [node, end, before, into] of [
      [nodes[1], n - 1, n - 2, lanes[0]],
      [nodes[0], 0, 1, lanes[1]],
    ] as const) {
      const j = lights.get(node);
      if (!j || !into) continue;
      const [px, pz] = [line[2 * end], line[2 * end + 1]],
        [dx, dz] = [px - line[2 * before], pz - line[2 * before + 1]],
        l = Math.hypot(dx, dz) || 1,
        [ux, uz] = [dx / l, dz / l],
        [cx, cz] = [j.x - px, j.z - pz];
      // The far side of a junction, which is for who comes the other way; and a road held twice by two tiles.
      if (Math.hypot(cx, cz) > 12 && cx * ux + cz * uz < 0) continue;
      const key = `${node} ${Math.round(Math.atan2(ux, uz) * 4)}`;
      if (done.has(key)) continue;
      done.add(key);
      const side = width / 2 + 0.6;
      out.push({ j, x: px - uz * side, y: y[end] + LIFT, z: pz + ux * side, yaw: Math.atan2(ux, uz) });
    }
  }
  return out;
}

const MOST = 512,
  /** Red, yellow, green for drivers; the fourth is for who walks across. */
  LAMPS = 4,
  LIT = { red: 0xff2a1a, yellow: 0xffb400, green: 0x1ee06a },
  DARK = 0x1a1d1f;

export function drawSignals(ctx: Ctx) {
  const box = new THREE.BoxGeometry(1, 1, 1),
    frame = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0x3a3f44 }), MOST * 3),
    lamps = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), MOST * LAMPS);
  for (const mesh of [frame, lamps]) {
    mesh.count = 0;
    // The instances are far apart: the box around the first ones must not hide the rest.
    mesh.frustumCulled = false;
  }
  ctx.stage.scene.add(frame, lamps);

  const tiles = new Map<string, { x: number; z: number; tile: LightTile }>();
  let poles: Head[] = [],
    changed = false;
  /** What each lamp shows now, to touch the GPU only when something turns. */
  let shown: number[] = [];

  const M = new THREE.Matrix4(),
    P = new THREE.Vector3(),
    Q = new THREE.Quaternion(),
    S = new THREE.Vector3(),
    UP = new THREE.Vector3(0, 1, 0),
    colourOf = new THREE.Color();
  /** A box of the pole at (right, up, towards the driver) metres from its foot. */
  const part = (
    mesh: THREE.InstancedMesh,
    i: number,
    h: Head,
    [r, u, f]: [number, number, number],
    size: [number, number, number],
  ) => {
    // Turned to the driver: its own +z looks back along the road, its +x to the driver's right.
    Q.setFromAxisAngle(UP, h.yaw + Math.PI);
    P.set(r, u, f).applyQuaternion(Q);
    P.x += h.x;
    P.y += h.y;
    P.z += h.z;
    mesh.setMatrixAt(i, M.compose(P, Q, S.set(...size)));
  };
  const build = () => {
    changed = false;
    poles = heads(tiles.values()).slice(0, MOST);
    poles.forEach((h, k) => {
      part(frame, 3 * k, h, [0, 1.7, 0], [0.14, 3.4, 0.14]);
      part(frame, 3 * k + 1, h, [0, 3.85, 0], [0.42, 1.05, 0.28]);
      part(frame, 3 * k + 2, h, [-0.22, 2.4, 0], [0.24, 0.34, 0.3]);
      for (const [n, up] of [4.18, 3.85, 3.52].entries())
        part(lamps, LAMPS * k + n, h, [0, up, 0.15], [0.22, 0.22, 0.04]);
      // Seen from across the road, to the left of the driver.
      part(lamps, LAMPS * k + 3, h, [-0.35, 2.4, 0], [0.04, 0.2, 0.2]);
    });
    frame.count = 3 * poles.length;
    lamps.count = LAMPS * poles.length;
    frame.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
    shown = [];
  };

  /**
   * The server's wall clock minus this device's, ms: its traffic goes by Unix time. Alone in the city, or before the
   * server answers in Unix time, the device's own clock does.
   */
  let offset = 0,
    asked = -Infinity,
    listening = false;
  const clock = () => {
    const link = ctx.find('link'),
      now = Date.now();
    if (link && !listening) {
      listening = true;
      link.on('pong', (m) => {
        // A count from the server's start is no wall clock.
        if (m.server > 1e12) offset = m.server - (m.at + Date.now()) / 2;
      });
    }
    if (link?.state === 'in' && now - asked > 10_000 && link.send({ type: 'ping', at: now })) asked = now;
    if (link?.state !== 'in') asked = -Infinity;
    return (now + offset) / 1000;
  };

  return {
    /** A tile has come (`tile`) or gone. */
    tile(key: string, x: number, z: number, tile?: LightTile) {
      if (tile) tiles.set(key, { x, z, tile });
      else tiles.delete(key);
      changed = true;
    },
    update() {
      if (changed) build();
      const t = clock();
      let turned = false;
      const set = (i: number, hex: number) => {
        if (shown[i] === hex) return;
        shown[i] = hex;
        lamps.setColorAt(i, colourOf.set(hex));
        turned = true;
      };
      for (let k = 0; k < poles.length; k++) {
        const { j, yaw } = poles[k],
          now = colour(j, yaw, t),
          feet = walk(j, yaw + Math.PI / 2, t);
        set(LAMPS * k, now === 'red' ? LIT.red : DARK);
        set(LAMPS * k + 1, now === 'yellow' ? LIT.yellow : DARK);
        set(LAMPS * k + 2, now === 'green' ? LIT.green : DARK);
        set(LAMPS * k + 3, feet === 'stop' ? LIT.red : feet === 'walk' || t % 1 < 0.5 ? LIT.green : DARK);
      }
      if (turned && lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
    },
  };
}
