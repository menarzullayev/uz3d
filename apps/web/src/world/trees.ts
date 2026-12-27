// The trees of the tile city: where they stand comes from the `trees` layer, what they look like from team art's plant
// models. One instanced mesh for every kind and detail level, filled again as the camera moves.
import { type AssetEntry, type CityManifest, drawPath, parseTileKey, tileBounds, tileKey } from '@uz3d/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Ctx } from '../engine/feature.ts';
import { createLibrary } from '../landmarks/library.ts';
import { wind } from '../landmarks/wind.ts';
import { arrange, type Grove, spot } from './groves.ts';
import { distance } from './select.ts';

const entries = new Map(
  Object.values(
    import.meta.glob<AssetEntry>('../../../../assets/registry/plant-*.json', { eager: true, import: 'default' }),
  ).map((entry) => [entry.code, entry]),
);
/** Trees of one kind per detail level, for each tier: what the graphics of such a device draws with ease. */
const CAPS = { low: [6, 40, 800], mid: [25, 200, 2000], high: [60, 600, 6000] } as const;
/** Tree files asked for at a time: the tiles of the ground come first. */
const AT_ONCE = 3;
/** Milliseconds before a file that failed is asked for again. */
const RETRY = 10_000;

interface Part {
  mesh: THREE.InstancedMesh;
  /** Where the model's geometry sits inside the model. */
  local: THREE.Matrix4;
}

export function startTrees(ctx: Ctx, manifest: CityManifest, assets: string) {
  const { scene, camera, renderer, quality } = ctx.stage;
  const layer = manifest.layers.trees ?? {};
  const caps = CAPS[quality.tier];
  const far = quality.treeRange;
  const ranges = [far * 0.1, far * 0.35, far] as const;
  const library = createLibrary(renderer, assets);
  const loader = new GLTFLoader();
  const groves = new Map<string, Grove>();
  const coming = new Set<string>();
  /** When each tile file that failed may be tried again. */
  const later = new Map<string, number>();
  /** For each kind, one part a detail level; empty while its model is on the way. */
  const kinds = new Map<string, Part[]>();
  let stale = true;

  const load = (kind: string) =>
    model(kind).catch((e) => {
      console.error(kind, e);
      setTimeout(load, RETRY, kind);
    });

  async function model(kind: string) {
    const entry = entries.get(kind);
    if (!entry) throw new Error(`no plant ${kind} in the registry`);
    const levels = await library.load(entry, quality.tier);
    const parts = levels.map((level, i) => {
      level.updateMatrixWorld(true);
      let source: THREE.Mesh | undefined;
      level.traverse((o) => {
        if (o instanceof THREE.Mesh) source ??= o;
      });
      if (!source) throw new Error(`${kind} has no mesh`);
      const mesh = new THREE.InstancedMesh(source.geometry, source.material, caps[i]);
      mesh.customDepthMaterial = source.customDepthMaterial;
      // Only the near ones throw a shadow worth its price.
      mesh.castShadow = mesh.receiveShadow = i === 0;
      // The instances stand all around: a sphere around the model says nothing about them.
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      return { mesh, local: source.matrixWorld.clone() };
    });
    kinds.set(kind, parts);
    stale = true;
  }

  async function fetchGrove(key: string) {
    const t = parseTileKey(key);
    const { x, z } = tileBounds(t);
    const response = await fetch(assets + drawPath('trees', t, manifest.version), {
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`${response.status} trees ${key}`);
    const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
    const grove: Grove = new Map();
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Points)) return;
      const at = o.geometry.getAttribute('position');
      const places = new Float32Array(at.count * 3);
      for (let i = 0; i < at.count; i++) places.set([at.getX(i) + x, at.getY(i), at.getZ(i) + z], i * 3);
      grove.set(o.name, places);
      if (!kinds.has(o.name)) {
        kinds.set(o.name, []);
        load(o.name);
      }
    });
    groves.set(key, grove);
    stale = true;
  }

  /** Asks for the nearest missing tree files and forgets those far behind. */
  function reach(px: number, pz: number) {
    const near: [number, string][] = [];
    const tile = 256;
    for (let ix = Math.floor((px - far) / tile); ix <= Math.floor((px + far) / tile); ix++)
      for (let iz = Math.floor((pz - far) / tile); iz <= Math.floor((pz + far) / tile); iz++) {
        const t = { level: 0, ix, iz };
        const d = distance(t, px, pz);
        if (d < far && layer[tileKey(t)]) near.push([d, tileKey(t)]);
      }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, key] of near) {
      if (coming.size >= AT_ONCE) break;
      if (groves.has(key) || coming.has(key) || (later.get(key) ?? 0) > performance.now()) continue;
      coming.add(key);
      fetchGrove(key)
        .catch((e) => {
          console.error(`trees ${key}`, e);
          later.set(key, performance.now() + RETRY);
        })
        .finally(() => coming.delete(key));
    }
    for (const key of groves.keys()) if (distance(parseTileKey(key), px, pz) > far + 2 * tile) groves.delete(key);
  }

  const place = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  function fill(px: number, pz: number) {
    const sorted = [...groves]
      .sort((a, b) => distance(parseTileKey(a[0]), px, pz) - distance(parseTileKey(b[0]), px, pz))
      .map(([, grove]) => new Map([...grove].filter(([kind]) => kinds.get(kind)?.length)));
    const counts = arrange(sorted, px, pz, ranges, caps, (kind, level, index, x, y, z) => {
      const part = kinds.get(kind)![level];
      const chance = spot(x, z);
      turn.setFromAxisAngle(up, chance * Math.PI * 2);
      size.setScalar(0.8 + 0.35 * ((chance * 61) % 1));
      place.compose(at.set(x, y, z), turn, size).multiply(part.local);
      part.mesh.setMatrixAt(index, place);
    });
    for (const [kind, parts] of kinds)
      for (const [level, { mesh }] of parts.entries()) {
        mesh.count = counts.get(kind)?.[level] ?? 0;
        // Only what is drawn goes to the graphics card again (a range of zero would mean all of it).
        if (!mesh.count) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
  }

  let since = Infinity;
  const last = new THREE.Vector2(Infinity, Infinity);
  return (dt: number) => {
    wind.time.value += dt;
    since += dt;
    if (since < 0.25) return;
    since = 0;
    const { x, z } = camera.position;
    reach(x, z);
    if (!stale && Math.hypot(x - last.x, z - last.y) < far * 0.02) return;
    stale = false;
    last.set(x, z);
    fill(x, z);
  };
}
