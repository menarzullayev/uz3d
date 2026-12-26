import type { Feature } from '../engine/feature.ts';
import { startDriving } from './drive.ts';
import { type Fleet, loadFleet } from './fleet.ts';

declare module '../engine/feature.ts' {
  interface Services {
    fleet: Fleet;
  }
}

let drive: Awaited<ReturnType<typeof startDriving>> | undefined;

export const vehicles: Feature = {
  name: 'vehicles',
  after: ['world'],
  async start(ctx) {
    const { renderer, scene, quality } = ctx.stage;
    const world = ctx.use('world');
    const fleet = await loadFleet(renderer, quality.tier !== 'low', world.cars.count);
    scene.add(fleet.mesh);
    ctx.provide('fleet', fleet);
    if (!ctx.params.has('still')) drive = await startDriving(ctx, world, fleet);
  },
  update(dt, ctx) {
    drive?.(dt);
    ctx.use('fleet').update(ctx.use('world').cars.matrices, ctx.stage.camera.position, ctx.stage.quality.far);
  },
};
export default vehicles;
