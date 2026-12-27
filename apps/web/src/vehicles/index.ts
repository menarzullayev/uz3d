import type * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { startDriving } from './drive.ts';
import { type Fleet, fetchFleet, loadFleet } from './fleet.ts';
import { drawOthers } from './others.ts';

declare module '../engine/feature.ts' {
  interface Services {
    fleet: Fleet;
  }
}

let drive: Awaited<ReturnType<typeof startDriving>> | undefined;
let others: ReturnType<typeof drawOthers> | undefined;
let files: ReturnType<typeof fetchFleet> | undefined;

export const vehicles: Feature = {
  name: 'vehicles',
  after: ['world'],
  /** The cars and the physics engine are fetched beside the city, not after it. */
  async load(ctx) {
    const { renderer, quality } = ctx.stage;
    const hero = ctx.params.has('still') ? undefined : (ctx.params.get('car') ?? 'cobalt');
    files = fetchFleet(renderer, quality.tier !== 'low', hero);
    await Promise.all([files.all, hero && import('@uz3d/core/physics')]);
  },
  async start(ctx) {
    const { renderer, scene, quality } = ctx.stage;
    const world = ctx.use('world');
    const fleet = await loadFleet(renderer, quality.tier !== 'low', world.cars.count, files);
    scene.add(fleet.mesh);
    ctx.stage.day.mirrors.add(fleet.mesh.material as THREE.MeshStandardMaterial);
    ctx.provide('fleet', fleet);
    others = drawOthers(ctx, fleet);
    if (!ctx.params.has('still')) drive = await startDriving(ctx, world, fleet);
  },
  update(dt, ctx) {
    drive?.(dt);
    others?.(dt);
    ctx.use('fleet').update(ctx.use('world').cars.matrices, ctx.stage.camera.position, ctx.stage.quality.far);
  },
};
export default vehicles;
