// What people stop at: team art's playgrounds, power poles, cash machines, tapchans, stalls and gates, where the `props`
// layer of the tile city says.
import { type AssetEntry, type CityIndex, drawPath, parseTileKey, TILE, tileBounds, tileKey } from '@uz3d/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ctx } from '../engine/feature.ts';
import { createLibrary } from '../landmarks/library.ts';

export interface Stand {
  code: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

declare module '../engine/feature.ts' {
  interface Services {
    /** Where art's props stand, in the tiles held: those within `far` metres of a point, of each kind the nearest first. */
    stands: { near(x: number, z: number, far: number): Stand[] };
  }
}

/** The post of a yard wall: no model of art's, built here; its place is the top of the wall. */
const POST = 'prop-wall-post';

/** A brick post with a concrete cap, reaching from a little over its place down into the ground. */
function postGeometry() {
  const painted = (geometry: THREE.BufferGeometry, hex: number) => {
    const colour = new THREE.Color(hex);
    const all = Array.from({ length: geometry.getAttribute('position').count }, () => [colour.r, colour.g, colour.b]);
    return geometry.setAttribute('color', new THREE.Float32BufferAttribute(all.flat(), 3));
  };
  return mergeGeometries([
    painted(new THREE.BoxGeometry(0.3, 4.4, 0.3).translate(0, -2.12, 0), 0xa87256),
    painted(new THREE.BoxGeometry(0.4, 0.09, 0.4).translate(0, 0.12, 0), 0xbdb6a8),
  ]);
}

/** How far they are drawn for each tier, metres. */
const FAR = { low: 150, mid: 220, high: 300 } as const;
/**
 * The counters of a bazaar are one kind here, whatever their goods: they are drawn by the hundred, so from a few steps
 * on they all share one model and one draw call.
 */
const COUNTER = 'prop-bazaar-row';
const kindOf = (code: string) => (code.startsWith(COUNTER) ? COUNTER : code);
/**
 * As many of one kind as are drawn at once: poles line every side street, counters fill a bazaar's square (120 of each
 * of the four goods, fewer on a weak phone), the others stand here and there.
 */
const most = (code: string, weak = false) =>
  code === POST ? 600 : code === 'prop-power-2' ? 160 : kindOf(code) === COUNTER ? (weak ? 120 : 480) : 24;

/**
 * Which model draws a stand `d` metres off, and which of its levels (0 is the finest). A counter shows its own goods,
 * and casts a shadow (level 0 does), within 30 m only; past 40 m it is a box under a roof. A weak phone draws no finest
 * level.
 */
export function pick(code: string, d: number, far: number, weak: boolean): [code: string, level: number] {
  if (kindOf(code) === COUNTER) {
    if (d < 30) return weak ? [COUNTER, 1] : [code, 0];
    return [COUNTER, d < 40 && !weak ? 1 : 2];
  }
  if (d < far * 0.15) return [code, weak ? 1 : 0];
  return [code, d < far * 0.45 && !weak ? 1 : 2];
}
/** Milliseconds before a tile that failed is asked for again. */
const RETRY = 10_000;

/** The places of one tile's `props` file: the point sets named after a prop, not the lamps beside them. */
export function standsOf(root: THREE.Object3D, x0: number, z0: number) {
  const out: Stand[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Points) || !o.name.startsWith('prop-')) return;
    const at = o.geometry.getAttribute('position');
    const way = o.geometry.getAttribute('normal');
    for (let i = 0; i < at.count; i++)
      out.push({
        code: o.name,
        x: at.getX(i) + x0,
        y: at.getY(i),
        z: at.getZ(i) + z0,
        yaw: way ? Math.atan2(way.getX(i), way.getZ(i)) : 0,
      });
  });
  return out;
}

/** For every kind the nearest within `far` of a point, each with its distance, as many as are drawn at once. */
export function nearby(stands: Iterable<Stand>, x: number, z: number, far: number, weak = false) {
  const out = new Map<string, [number, Stand][]>();
  for (const stand of stands) {
    const d = Math.hypot(stand.x - x, stand.z - z);
    if (d > far) continue;
    const kind = kindOf(stand.code);
    const list = out.get(kind);
    if (list) list.push([d, stand]);
    else out.set(kind, [[d, stand]]);
  }
  for (const [code, list] of out) out.set(code, list.sort((a, b) => a[0] - b[0]).slice(0, most(code, weak)));
  return out;
}

export function startStands(ctx: Ctx, city: CityIndex, assets: string) {
  const { scene, camera, renderer, quality } = ctx.stage;
  const far = FAR[quality.tier];
  const entries = new Map(
    Object.values(
      import.meta.glob<AssetEntry>(
        '../../../../assets/registry/prop-{playground,playground-2,power,power-2,atm,atm-2,tapchan,tapchan-2,melon,melon-2,gate,gate-2,gate-3,ev,bazaar-row,bazaar-row-2,bazaar-row-3,bazaar-row-4}.json',
        { eager: true, import: 'default' },
      ),
    ).map((entry) => [entry.code, entry]),
  );
  // On a weak phone the gate painted on the wall will do.
  if (quality.tier === 'low') for (const code of ['prop-gate', 'prop-gate-2', 'prop-gate-3']) entries.delete(code);
  const library = createLibrary(renderer, assets);
  // Not on a weak phone: one draw call more.
  const post =
    quality.tier === 'low'
      ? undefined
      : new THREE.InstancedMesh(postGeometry(), ctx.stage.surface({ vertexColors: true, roughness: 0.95 }), most(POST));
  const loader = new GLTFLoader();
  const tiles = new Map<string, Stand[]>();
  const coming = new Set<string>();
  const later = new Map<string, number>();
  /** For each kind, one mesh a detail level, near to far; empty while its model is on the way. */
  const kinds = new Map<string, { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[]>();
  if (post) {
    post.castShadow = post.receiveShadow = true;
    post.frustumCulled = false;
    post.count = 0;
    post.visible = false;
    scene.add(post);
    kinds.set(POST, [{ mesh: post, local: new THREE.Matrix4() }]);
  }
  let stale = false;
  // For who puts something beside them (people: a seller at a stall).
  ctx.provide('stands', {
    near: (x, z, r) =>
      [...nearby([...tiles.values()].flat(), x, z, r, quality.tier === 'low').values()]
        .flat()
        .map(([, stand]) => stand),
  });

  async function model(code: string, entry: AssetEntry) {
    const models = await library.load(entry, quality.tier);
    const levels = models.map((level, i) => {
      level.updateMatrixWorld(true);
      let source: THREE.Mesh | undefined;
      level.traverse((o) => {
        if (o instanceof THREE.Mesh) source ??= o;
      });
      if (!source) throw new Error(`${code} has no mesh`);
      const mesh = new THREE.InstancedMesh(source.geometry, source.material, most(code));
      mesh.name = `${code}:${i}`;
      mesh.castShadow = mesh.receiveShadow = i === 0 && quality.tier !== 'low';
      // The instances stand all around: a sphere around the model says nothing about them.
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, local: source.matrixWorld.clone() };
    });
    kinds.set(code, levels);
    stale = true;
  }

  async function load(key: string) {
    const t = parseTileKey(key);
    const response = await fetch(assets + drawPath('props', t, city.version), { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${response.status} props ${key}`);
    const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
    const { x, z } = tileBounds(t);
    // A weak phone draws no posts, so it keeps none.
    const stands = standsOf(gltf.scene, x, z).filter((s) => post || s.code !== POST);
    tiles.set(key, stands);
    for (const code of new Set(stands.flatMap((s) => [s.code, kindOf(s.code)]))) {
      const entry = entries.get(code);
      if (!entry || kinds.has(code)) continue;
      kinds.set(code, []);
      model(code, entry).catch((e) => {
        // Asked for again with the next tile that has one.
        kinds.delete(code);
        console.error(code, e);
      });
    }
    stale = true;
  }

  function reach(px: number, pz: number) {
    const near: [number, string][] = [];
    for (let ix = Math.floor((px - far) / TILE); ix <= Math.floor((px + far) / TILE); ix++)
      for (let iz = Math.floor((pz - far) / TILE); iz <= Math.floor((pz + far) / TILE); iz++) {
        const t = { level: 0, ix, iz };
        if (city.has('props', t)) near.push([Math.hypot((ix + 0.5) * TILE - px, (iz + 0.5) * TILE - pz), tileKey(t)]);
      }
    for (const [, key] of near.sort((a, b) => a[0] - b[0])) {
      if (coming.size >= 2) break;
      if (tiles.has(key) || coming.has(key) || (later.get(key) ?? 0) > performance.now()) continue;
      coming.add(key);
      load(key)
        .catch((e) => {
          later.set(key, performance.now() + RETRY);
          console.error(`stands ${key}`, e);
        })
        .finally(() => coming.delete(key));
    }
    for (const key of tiles.keys()) {
      const { x, z, size } = tileBounds(parseTileKey(key));
      if (Math.hypot(x + size / 2 - px, z + size / 2 - pz) > far + 2 * size) tiles.delete(key);
    }
  }

  const place = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const last = new THREE.Vector2(Infinity, Infinity);
  let since = Infinity;
  return (dt: number) => {
    since += dt;
    if (since < 0.5) return;
    since = 0;
    const { x, z } = camera.position;
    reach(x, z);
    if (!stale && Math.hypot(x - last.x, z - last.y) < 4) return;
    stale = false;
    last.set(x, z);
    const near = nearby([...tiles.values()].flat(), x, z, far, quality.tier === 'low');
    for (const levels of kinds.values()) for (const { mesh } of levels) mesh.count = 0;
    for (const list of near.values())
      for (const [d, stand] of list) {
        const [code, fit] = pick(stand.code, d, far, quality.tier === 'low');
        // The plain counter stands in for goods whose own model is not there.
        const levels = kinds.get(code) ?? kinds.get(kindOf(code));
        const level = levels?.[Math.min(levels.length - 1, fit)];
        // Its model may still be on the way.
        if (!level) continue;
        turn.setFromAxisAngle(up, stand.yaw);
        place.compose(at.set(stand.x, stand.y, stand.z), turn, one).multiply(level.local);
        level.mesh.setMatrixAt(level.mesh.count++, place);
      }
    for (const levels of kinds.values())
      for (const { mesh } of levels) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
  };
}
