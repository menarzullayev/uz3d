// People of the city. Service `people`: add, move and remove characters (the player on foot, pedestrians).
import * as THREE from 'three';
import type { Feature } from '../engine/feature.ts';
import { type Crowd, createCrowd, loadModel } from './crowd.ts';
import { lookFor, random } from './looks.ts';
import { startOnFoot } from './onfoot.ts';
import { followWalkers } from './walkers.ts';

declare module '../engine/feature.ts' {
  interface Services {
    people: Crowd;
  }
}

/** Room for everyone on the street and the players around. */
const CAPACITY = 800;
let walk: ((dt: number) => void) | undefined;
let onFoot: ((dt: number) => void) | undefined;

export const people: Feature = {
  name: 'people',
  // After the car, so that on foot the camera and `player` are the person's.
  after: ['world', 'vehicles'],
  async start(ctx) {
    const { scene, quality } = ctx.stage;
    let crowd: Crowd;
    try {
      const material = ctx.stage.surface({ roughness: 0.85 });
      crowd = createCrowd(await loadModel(), CAPACITY, quality.tier, material);
    } catch (e) {
      // A crowd must never be the reason that nobody can drive.
      console.error(`people: assets/people/people.glb did not load, the city runs without people: ${e}`);
      return;
    }
    scene.add(crowd.mesh);
    ctx.provide('people', crowd);
    if (ctx.find('player') && ctx.find('fleet')) onFoot = startOnFoot(ctx, crowd);
    // Until the city sends its own pedestrians, the walkers of the prototype city get real bodies.
    const walkers = ctx.find('world')?.people;
    if (!walkers) return;
    for (const o of scene.children)
      if (o instanceof THREE.InstancedMesh && o.instanceMatrix.array === walkers.matrices) o.visible = false;
    const count = Math.min(walkers.count, Number(ctx.params.get('walkers') ?? walkers.count));
    const rnd = random(7);
    const cast = Array.from({ length: count }, (_, i) => crowd.add(lookFor(i), { onPhone: rnd() < 0.08 }));
    walk = followWalkers(walkers.matrices, cast);
  },
  update(dt, ctx) {
    walk?.(dt);
    onFoot?.(dt);
    ctx.find('people')?.update(dt, ctx.stage.camera.position);
  },
};
export default people;
