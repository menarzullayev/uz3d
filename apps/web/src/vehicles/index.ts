import type { Feature } from '../engine/feature.ts';
import { startDriving } from './drive.ts';
import { type Fleet, loadFleet } from './fleet.ts';
import { drawOthers } from './others.ts';
import { solidCars } from './solid.ts';

declare module '../engine/feature.ts' {
  interface Services {
    fleet: Fleet;
  }
}

let drive: Awaited<ReturnType<typeof startDriving>> | undefined;
let others: ReturnType<typeof drawOthers> | undefined;
let solid: ReturnType<typeof solidCars> | undefined;

export const vehicles: Feature = {
  name: 'vehicles',
  after: ['world'],
  async start(ctx) {
    const { renderer, scene, quality } = ctx.stage;
    const world = ctx.use('world');
    const fleet = await loadFleet(renderer, quality.tier !== 'low', world.cars.count);
    scene.add(fleet.mesh);
    ctx.provide('fleet', fleet);
    solid = solidCars(world.cars, fleet.size);
    solid.alone();
    others = drawOthers(ctx, fleet, solid);
    if (!ctx.params.has('still')) drive = await startDriving(ctx, world, fleet, solid);
  },
  update(dt, ctx) {
    drive?.(dt);
    others?.(dt);
    // Connected, the traffic is the server's, the same for everybody: the painted cars of the small city go.
    const cars = (ctx.find('link')?.state === 'in' && solid?.hidden) || ctx.use('world').cars.matrices;
    ctx.use('fleet').update(cars, ctx.stage.camera.position, ctx.stage.quality.far);
  },
};
export default vehicles;
