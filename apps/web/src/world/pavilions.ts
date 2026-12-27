// The metro entrances of the city: team art's pavilion over each, where `metro.json` of pipeline/city says.
import type { AssetEntry } from '@uz3d/core';
import * as THREE from 'three';
import registry from '../../../../assets/registry/prop-metro.json';
import type { Ctx } from '../engine/feature.ts';
import { createLibrary } from '../landmarks/library.ts';

/** The middle of the pavilion on the ground, and which way its open side looks on the map. */
type Pavilion = [x: number, y: number, z: number, nx: number, nz: number];

/** How far pavilions are drawn for each tier, metres. */
const FAR = { low: 150, mid: 220, high: 300 } as const;
/** As many as can stand within that range at once. */
const MOST = 16;

export function startPavilions(ctx: Ctx, assets: string, version: string) {
  const { scene, camera, renderer, quality } = ctx.stage;
  const far = FAR[quality.tier];
  /** One mesh a level of detail, near to far; `local` is where the geometry sits inside the model. */
  let levels: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] = [];
  let pavilions: Pavilion[] = [];
  const last = new THREE.Vector2(Infinity, Infinity);

  async function load() {
    const response = await fetch(`${assets}city/${version}/metro.json`, { signal: AbortSignal.timeout(20_000) });
    // A city from before pavilions has no such file.
    if (!response.ok) return;
    const list = ((await response.json()).pavilions ?? []) as Pavilion[];
    const models = await createLibrary(renderer, assets).load(registry as unknown as AssetEntry, quality.tier);
    levels = models.map((model, i) => {
      model.updateMatrixWorld(true);
      let source: THREE.Mesh | undefined;
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) source ??= o;
      });
      if (!source) throw new Error('prop-metro has no mesh');
      const mesh = new THREE.InstancedMesh(source.geometry, source.material, MOST);
      mesh.castShadow = mesh.receiveShadow = i === 0 && quality.tier !== 'low';
      // The instances stand all around: a sphere around the model says nothing about them.
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return { mesh, local: source.matrixWorld.clone() };
    });
    pavilions = list;
  }
  load().catch((e) => console.error('metro pavilions', e));

  const place = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  return () => {
    const { x, z } = camera.position;
    if (!pavilions.length || Math.hypot(x - last.x, z - last.y) < 3) return;
    last.set(x, z);
    for (const { mesh } of levels) mesh.count = 0;
    const near = pavilions
      .map((p): [number, Pavilion] => [Math.hypot(p[0] - x, p[2] - z), p])
      .filter(([d]) => d < far)
      .sort((a, b) => a[0] - b[0])
      .slice(0, MOST);
    for (const [d, [px, py, pz, nx, nz]] of near) {
      const level = levels[Math.min(levels.length - 1, d < far * 0.15 ? 0 : d < far * 0.45 ? 1 : 2)];
      turn.setFromAxisAngle(up, Math.atan2(nx, nz));
      place.compose(at.set(px, py, pz), turn, one).multiply(level.local);
      level.mesh.setMatrixAt(level.mesh.count++, place);
    }
    for (const { mesh } of levels) mesh.instanceMatrix.needsUpdate = true;
  };
}
