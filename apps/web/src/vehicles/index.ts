import { VEHICLES } from '@uz3d/core/physics/vehicles';
import type * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { read } from '../ui/settings.ts';
import { carDoor } from './boarding.ts';
import { createCars } from './cars.ts';
import { CAR_KEY, firstCar, startDriving } from './drive.ts';
import { drivingEffects } from './effects.ts';
import { type Fleet, fetchFleet, loadFleet } from './fleet.ts';
import { drawOthers } from './others.ts';
import { carRadio } from './radio.ts';
import { sceneStreet } from './scene-street.ts';
import { solidCars } from './solid.ts';

declare module '../engine/feature.ts' {
  interface Services {
    fleet: Fleet;
    /** The cars one can drive or walk into: the painted ones when alone, the server's near the player when connected. */
    solidCars: ReturnType<typeof solidCars>;
  }
}

let drive: Awaited<ReturnType<typeof startDriving>> | undefined;
let others: ReturnType<typeof drawOthers> | undefined;
let solid: ReturnType<typeof solidCars> | undefined;
let effects: ReturnType<typeof drivingEffects> | undefined;
let door: ReturnType<typeof carDoor> | undefined;
let street: ReturnType<typeof sceneStreet>;
let files: ReturnType<typeof fetchFleet> | undefined;
let asked = false;

export const vehicles: Feature = {
  name: 'vehicles',
  after: ['world'],
  /** The cars and the physics engine are fetched beside the city, not after it. */
  async load(ctx) {
    const { renderer, quality } = ctx.stage;
    const hero = ctx.params.has('still') ? undefined : firstCar(VEHICLES, ctx.params.get('car'), read(CAR_KEY));
    files = fetchFleet(renderer, quality.tier !== 'low', hero);
    // the own car is waited for; one that does not come is drawn as the street draws it
    await Promise.all([files.all, files.first?.file.catch(() => {}), hero && import('@uz3d/core/physics')]);
  },
  async start(ctx) {
    const { renderer, scene, quality } = ctx.stage;
    const world = ctx.use('world');
    const fleet = await loadFleet(renderer, quality.tier !== 'low', world.cars.count, files, ctx.stage.day.dark);
    // A shadow map that rests for some frames would let the shadow of a moving car jump: there only the soft spot is left.
    fleet.mesh.castShadow = quality.shadowEvery === 1;
    scene.add(fleet.mesh);
    // only the weak tier's fleet carries a sky of its own, which must grow dark with the day
    if (quality.tier === 'low') ctx.stage.day.mirrors.add(fleet.mesh.material as THREE.MeshStandardMaterial);
    ctx.provide('fleet', fleet);
    solid = solidCars(world.cars, fleet.size);
    solid.alone();
    ctx.provide('solidCars', solid);
    const cars = createCars(() => ctx.find('link')?.others() ?? []);
    ctx.provide('cars', cars.service);
    street = sceneStreet(ctx, fleet);
    others = drawOthers(ctx, fleet, solid, cars, street?.cars);
    // before the driving: it tells the effects of the tiles
    effects = drivingEffects(ctx, fleet, cars);
    door = carDoor(ctx, fleet);
    carRadio(ctx);
    if (!ctx.params.has('still')) drive = await startDriving(ctx, world, fleet, solid, others.cars, cars, street?.tile);
  },
  update(dt, ctx) {
    // the first frame: one can drive, and the near cars may take the line
    if (!asked) {
      asked = true;
      ctx
        .use('fleet')
        .more()
        .catch((e) => console.error('the near cars did not come, the far ones stay:', e));
    }
    door?.(dt);
    drive?.(dt);
    street?.step(dt);
    others?.(dt);
    effects?.(dt);
    // Connected, the traffic is the server's, the same for everybody: the painted cars of the small city go.
    const cars = (ctx.find('link')?.state === 'in' && solid?.hidden) || ctx.use('world').cars.matrices;
    ctx.use('fleet').update(cars, ctx.stage.camera.position, ctx.stage.quality.far);
  },
};
export default vehicles;
