// What stands along a main street: a metal fence on the kerb, flags, camera poles at the lights and signs at the
// crossings. Placed from the logic tiles the city already has, so an older city gets them too. Seen, not solid:
// shortcut: cars pass through the fence; put it into the city build (tiles' `walls`) when it should stop them.
import { type AssetEntry, TILE, type TileLogic } from '@uz3d/core';
import { bilinear } from '@uz3d/core/physics/terrain';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { followTiles } from '../vehicles/tiles.ts';
import { SQUARE } from './chorsu.ts';
import { wave } from './flag.ts';
import { createLibrary } from './library.ts';
import { bulb, bulbs, MADE, MARKET, merged, paint } from './market.ts';

export interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
/** By what stands there: a prop's code, or `zebra` for the crossing's sign. */
export type Furniture = Record<string, Spot[]>;
export interface Held {
  x: number;
  z: number;
  tile: TileLogic;
}

const MAIN = new Set(['primary', 'secondary', 'trunk']);
/** Length of one panel of prop-fence, metres. */
const PIECE = 2;
/** From the edge of the asphalt: people walk from 1.1 m out, so the fence stands between them and the cars. */
const OUT = { fence: 0.5, sign: 0.6, flag: 0.8 };
/** Metres of street from one flag to the next, and the least between two camera poles. */
const FLAGS = 36;
const CAMERAS = 30;
/** Grid cell for the roads near a point, metres. */
const CELL = 16;

interface Piece {
  road: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  driven: boolean;
}

/** Every road of the held tiles, cut into its straight pieces and filed by the cells each may reach into. */
function index(tiles: Held[]) {
  const cells = new Map<string, Piece[]>();
  for (const { x, z, tile } of tiles)
    for (const r of tile.roads) {
      const driven = r.lanes[0] + r.lanes[1] > 0;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const [ax, az, bx, bz] = [r.line[i] + x, r.line[i + 1] + z, r.line[i + 2] + x, r.line[i + 3] + z];
        const piece = { road: r.id, ax, az, bx, bz, half: r.width / 2, driven };
        const reach = piece.half + 2;
        for (let cx = Math.floor((Math.min(ax, bx) - reach) / CELL); cx <= (Math.max(ax, bx) + reach) / CELL; cx++)
          for (let cz = Math.floor((Math.min(az, bz) - reach) / CELL); cz <= (Math.max(az, bz) + reach) / CELL; cz++) {
            const list = cells.get(`${cx},${cz}`);
            if (list) list.push(piece);
            else cells.set(`${cx},${cz}`, [piece]);
          }
      }
    }
  return cells;
}

/** Whether something put at x, z beside `road`, which runs (ux, uz) there, would stand in another road's way. */
function inTheWay(cells: Map<string, Piece[]>, road: string, x: number, z: number, ux: number, uz: number) {
  return (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some((p) => {
    if (p.road === road) return false;
    const [dx, dz] = [p.bx - p.ax, p.bz - p.az];
    const long = dx * dx + dz * dz;
    const t = long ? Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / long)) : 0;
    const d = Math.hypot(x - p.ax - dx * t, z - p.az - dz * t);
    // A road or a way that crosses needs a gap; one that runs alongside only its own asphalt.
    const across = Math.abs(ux * dz - uz * dx) > 0.42 * Math.sqrt(long);
    return across ? d < p.half + 1.2 : p.driven && d < p.half + 0.3;
  });
}

/** Metres of a road before this part of it: a road is cut at every tile border, the spacing along it is not. */
function runsBefore(tiles: Held[]) {
  type Road = TileLogic['roads'][number];
  const ends = new Map<string, Road>();
  for (const { tile } of tiles) for (const r of tile.roads) if (r.nodes[1].startsWith('c')) ends.set(r.nodes[1], r);
  const length = ({ line }: Road) => {
    let sum = 0;
    for (let i = 2; i < line.length; i += 2) sum += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
    return sum;
  };
  // The count stops a ring road from being followed for ever.
  const before = (r: Road, seen = 0): number => {
    const last = ends.get(r.nodes[0]);
    return last && seen < 64 ? before(last, seen + 1) + length(last) : 0;
  };
  return before;
}

export function furniture(tiles: Held[]): Furniture {
  const out: Furniture = { 'prop-fence': [], 'prop-flagpole': [], 'prop-camera': [], zebra: [] };
  const cells = index(tiles);
  const zebras = tiles.flatMap(({ x, z, tile }) =>
    (tile.zebras ?? []).map(([px, pz, ux, uz, width]) => ({ x: px + x, z: pz + z, ux, uz, half: width / 2 })),
  );
  const atZebra = (x: number, z: number) =>
    zebras.some(
      (c) =>
        Math.abs((x - c.x) * c.ux + (z - c.z) * c.uz) < 4 && Math.abs((z - c.z) * c.ux - (x - c.x) * c.uz) < c.half + 3,
    );
  const signals = new Set(tiles.flatMap(({ tile }) => tile.signals));
  const before = runsBefore(tiles);
  /** The ground anywhere in the held tiles: a thing beside a road may stand in the next tile. */
  const groundAt = (x: number, z: number) => {
    const t = tiles.find((t) => x >= t.x && x < t.x + TILE && z >= t.z && z < t.z + TILE);
    return t && bilinear(t.tile.heights, x - t.x, z - t.z);
  };

  for (const { x: x0, z: z0, tile } of tiles) {
    /** The ground under a point of this tile, or nothing where the road leaves it: a bridge, a tunnel. */
    const height = (x: number, z: number, road: number) => {
      const ground = groundAt(x, z) ?? bilinear(tile.heights, x - x0, z - z0);
      return Math.abs(road - ground) < 1.5 ? road : undefined;
    };
    for (const r of tile.roads) {
      if (!MAIN.has(r.kind)) continue;
      const half = r.width / 2;
      /** Metres along the road where the piece before ended. */
      let run = before(r);
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const [ax, az] = [r.line[i] + x0, r.line[i + 1] + z0];
        const [dx, dz] = [r.line[i + 2] + x0 - ax, r.line[i + 3] + z0 - az];
        const long = Math.hypot(dx, dz);
        if (long < 0.01) continue;
        const [ux, uz] = [dx / long, dz / long];
        const [ya, yb] = [r.y[i / 2], r.y[i / 2 + 1]];
        /** The place `s` metres along this piece and `side` (+1 right, -1 left) `off` metres out, if it is free. */
        const beside = (s: number, side: number, off: number) => {
          const x = ax + ux * s - uz * side * (half + off);
          const z = az + uz * s + ux * side * (half + off);
          const y = height(x, z, ya + ((yb - ya) * s) / long);
          if (y === undefined || atZebra(x, z) || inTheWay(cells, r.id, x, z, ux, uz)) return;
          return { x, y, z };
        };
        // Every `step` metres of the whole road, not of this piece of it: the line has no gaps at its bends.
        const every = (step: number) => {
          const out: number[] = [];
          for (let d = step / 2 - (run % step); d < long; d += step) if (d >= 0) out.push(d);
          return out;
        };
        // The panel's length is its X, the flag's cloth goes out along X too: away from the street.
        for (const d of every(PIECE))
          for (const side of [1, -1]) {
            const at = beside(d, side, OUT.fence);
            if (at) out['prop-fence'].push({ ...at, yaw: Math.atan2(-uz, ux) });
          }
        for (const d of every(FLAGS)) {
          const at = beside(d, 1, OUT.flag);
          if (at) out['prop-flagpole'].push({ ...at, yaw: Math.atan2(-ux, -uz) });
        }
        run += long;
      }
      // A camera pole where the road ends at traffic lights, on its right.
      for (const end of [0, 1]) {
        const n = r.y.length - 1;
        const [at, next] = end ? [n, n - 1] : [0, 1];
        if (!signals.has(r.nodes[end])) continue;
        const [px, pz] = [r.line[2 * at] + x0, r.line[2 * at + 1] + z0];
        const [dx, dz] = [r.line[2 * next] + x0 - px, r.line[2 * next + 1] + z0 - pz];
        const long = Math.hypot(dx, dz) || 1;
        const back = Math.min(long, half + 2);
        const [ux, uz] = [dx / long, dz / long];
        const x = px + ux * back + uz * (half + 1);
        const z = pz + uz * back - ux * (half + 1);
        const y = height(x, z, r.y[at]);
        if (y === undefined || out['prop-camera'].some((c) => Math.hypot(c.x - x, c.z - z) < CAMERAS)) continue;
        out['prop-camera'].push({ x, y, z, yaw: Math.atan2(ux, uz) });
      }
    }
    // A sign on each kerb of every crossing, facing those who drive up to it.
    for (const [px, pz, ux, uz, width] of tile.zebras ?? []) {
      for (const side of [1, -1]) {
        const x = px + x0 - uz * side * (width / 2 + OUT.sign) - ux * side * 2.4;
        const z = pz + z0 + ux * side * (width / 2 + OUT.sign) - uz * side * 2.4;
        const y = groundAt(x, z) ?? bilinear(tile.heights, x - x0, z - z0);
        if (y !== undefined) out.zebra.push({ x, y, z, yaw: Math.atan2(-ux * side, -uz * side) });
      }
    }
  }
  // Chorsu's square, where the tile under each place says how high the ground is.
  const standing = [...SQUARE, ...MARKET];
  const things: { code: string; x: number; z: number; yaw: number; up?: number }[] = [...standing, ...bulbs(standing)];
  for (const { code, x, z, yaw, up = 0 } of things) {
    const held = tiles.find((t) => x >= t.x && x < t.x + TILE && z >= t.z && z < t.z + TILE);
    if (!held) continue;
    const spot = { x, y: bilinear(held.tile.heights, x - held.x, z - held.z) + up, z, yaw };
    out[code] ??= [];
    out[code].push(spot);
  }
  return out;
}

/** Lamps as light, for core (see lamps.ts for the street's): `up` metres from the spot to the light itself. */
const lampsAt = (spots: Spot[] = [], up: number, height: number, power: number, reach: number) =>
  spots.map(({ x, y, z }) => ({ x, y: y + up, z, height, colour: [1, 0.74, 0.44] as const, power, reach }));

/** The sign of a crossing: a blue square, a white triangle and the one who walks, on a grey pole. Faces +Z. */
export function crossingSign() {
  /** A flat shape on the plate's face, corners as x, y pairs anticlockwise; `over` metres above it. */
  const mark = (hex: string, over: number, ...xy: number[]) => {
    const shape = new THREE.Shape();
    shape.moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) shape.lineTo(xy[i], xy[i + 1]);
    return paint(new THREE.ShapeGeometry(shape).translate(0, 2.55, 0.02 + over), hex);
  };
  const plate = paint(new THREE.BoxGeometry(0.7, 0.7, 0.03).translate(0, 2.55, 0), '#1557b0');
  // From behind a sign is bare metal.
  const metal = new THREE.Color('#7d8389');
  const [normal, colour] = [plate.getAttribute('normal'), plate.getAttribute('color')];
  for (let i = 0; i < normal.count; i++) if (normal.getZ(i) < -0.5) colour.setXYZ(i, metal.r, metal.g, metal.b);
  const parts = [
    paint(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6).translate(0, 1.1, 0), '#7d8389'),
    plate,
    mark('#f2f2f2', 0, -0.3, -0.27, 0.3, -0.27, 0, 0.3),
    // Head, body, the leg forward and the leg behind.
    mark('#111111', 0.002, -0.015, 0.08, 0.045, 0.08, 0.045, 0.14, -0.015, 0.14),
    mark('#111111', 0.002, -0.05, -0.07, 0.01, -0.07, 0.04, 0.07, -0.02, 0.07),
    mark('#111111', 0.002, -0.13, -0.22, -0.08, -0.22, 0, -0.07, -0.05, -0.05),
    mark('#111111', 0.002, 0.05, -0.22, 0.1, -0.22, 0.02, -0.05, -0.03, -0.07),
  ];
  return merged(parts);
}

/** How far the furniture is drawn, metres. The weak tier has none: every kind is one more draw call it cannot spare. */
const FAR = { low: 0, mid: 140, high: 250 } as const;
/** As many of a kind as are drawn at once. */
const most = (code: string) => ({ 'prop-fence': 2400, 'prop-flagpole': 60, zebra: 120, bulb: 40 })[code] ?? 24;

export function startStreet(ctx: Ctx, assets = 'assets/') {
  const { scene, camera, renderer, quality } = ctx.stage;
  const far = FAR[quality.tier];
  if (!far) return undefined;
  const entries = Object.values(
    import.meta.glob<AssetEntry>(
      [
        '../../../../assets/registry/plant-flowers*.json',
        '../../../../assets/registry/prop-{fence,flagpole,camera,parklamp,bench,cafe,cafe-2,cafe-3,bazaar-row,bazaar-row-2,bazaar-row-3,bazaar-row-4,melon,melon-2,tandir}.json',
      ],
      { eager: true, import: 'default' },
    ),
  );
  /** For each kind, one mesh a detail level, near to far. */
  const kinds = new Map<string, { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]>();
  let stale = false;
  function add(code: string, sources: THREE.Mesh[]) {
    kinds.set(
      code,
      sources.map((source, i) => {
        const mesh = new THREE.InstancedMesh(source.geometry, source.material, most(code));
        mesh.castShadow = mesh.receiveShadow = i === 0 && code !== 'bulb';
        // The instances stand all around: a sphere around the model says nothing about them.
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, local: source.matrixWorld.clone() };
      }),
    );
    stale = true;
  }
  add('zebra', [new THREE.Mesh(crossingSign(), ctx.stage.surface({ vertexColors: true, roughness: 0.5 }))]);
  // The umbrellas are seen from under them too.
  const cloth = ctx.stage.surface({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  for (const [code, make] of Object.entries(MADE)) add(code, [new THREE.Mesh(make(), cloth)]);
  // Unlit and brighter than white after dark, so that the bulbs glow.
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  add('bulb', [new THREE.Mesh(bulb(), glow)]);
  const library = createLibrary(renderer, assets);
  for (const entry of entries)
    library
      .load(entry, quality.tier)
      .then((levels) =>
        add(
          entry.code,
          levels.map((level) => {
            level.updateMatrixWorld(true);
            let source: THREE.Mesh | undefined;
            level.traverse((o) => {
              if (o instanceof THREE.Mesh) source ??= o;
            });
            if (!source) throw new Error(`${entry.code} has no mesh`);
            if (entry.code === 'prop-flagpole') wave(source);
            return source;
          }),
        ),
      )
      .catch((e) => console.error(entry.code, e));

  const tiles = new Map<string, Held>();
  let placed: Furniture | undefined;
  let follow: ((x: number, z: number) => unknown) | undefined;
  followTiles({ add() {}, remove() {} }, (key, x, z, tile) => {
    if (tile) tiles.set(key, { x, z, tile });
    else tiles.delete(key);
    placed = undefined;
    stale = true;
  })
    .then((f) => {
      follow = f;
    })
    .catch((e) => console.error('street furniture', e));

  const matrix = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const last = new THREE.Vector2(Infinity, Infinity);
  let since = Infinity;
  return (dt: number) => {
    glow.color.setScalar(0.8 + 3.2 * ctx.stage.day.dark.value);
    since += dt;
    if (since < 0.5) return;
    since = 0;
    const { x, z } = camera.position;
    follow?.(x, z);
    if (!stale && Math.hypot(x - last.x, z - last.y) < 4) return;
    stale = false;
    last.set(x, z);
    if (!placed) {
      placed = furniture([...tiles.values()]);
      ctx.stage.lamps?.set('square', lampsAt(placed['prop-parklamp'], 3.6, 3.6, 0.6, 16));
      ctx.stage.lamps?.set('market', lampsAt(placed.bulb, 0, 2.3, 0.8, 7));
    }
    for (const [code, levels] of kinds) {
      for (const { mesh } of levels) mesh.count = 0;
      // Nearest first, so that what does not fit is what is far.
      const near = (placed[code] ?? [])
        .map((s) => [Math.hypot(s.x - x, s.z - z), s] as const)
        .filter(([d]) => d < far)
        .sort((a, b) => a[0] - b[0]);
      for (const [d, spot] of near) {
        const level = levels[Math.min(levels.length - 1, d < 35 ? 0 : d < 90 ? 1 : 2)];
        if (level.mesh.count >= most(code)) continue;
        turn.setFromAxisAngle(up, spot.yaw);
        matrix.compose(at.set(spot.x, spot.y, spot.z), turn, one).multiply(level.local);
        level.mesh.setMatrixAt(level.mesh.count++, matrix);
      }
      for (const { mesh } of levels) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
}
