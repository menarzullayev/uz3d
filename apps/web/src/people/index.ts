// People of the city. Service `people`: add, move and remove characters (the player on foot, pedestrians).
import * as THREE from 'three';
import type { Day } from '../../../game/src/life/walkers.ts';
import type { Feature } from '../engine/feature.ts';
import { followTiles } from '../vehicles/tiles.ts';
import { type Crowd, createCrowd, loadModel } from './crowd.ts';
import { movers } from './dodge.ts';
import { createGround } from './ground.ts';
import { winterAt } from './looks.ts';
import { startMahalla } from './mahalla.ts';
import { startOnFoot } from './onfoot.ts';
import { startOthers } from './others.ts';
import { AROUND, startPedestrians } from './pedestrians.ts';
import type { Place } from './places.ts';

declare module '../engine/feature.ts' {
  interface Services {
    people: Crowd;
  }
}

/** Room for everyone on the street and the players around. */
const CAPACITY = 800;
let pedestrians: ((dt: number) => void) | undefined;
let onFoot: ReturnType<typeof startOnFoot> | undefined;
let others: (() => void) | undefined;
let mahalla: ReturnType<typeof startMahalla> | undefined;
let follow: ((dt: number) => void) | undefined;

export const people: Feature = {
  name: 'people',
  late: true,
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
    // The streamed city has real ground. The tiles are followed as the car's physics follows them, around the camera.
    const ground = ctx.params.get('world') === 'tiles' ? createGround() : undefined;
    if (ground) {
      // It only ever calls `add` and `remove`.
      const load = await followTiles(ground as unknown as Parameters<typeof followTiles>[0]);
      const { position } = ctx.stage.camera;
      await load(position.x, position.z);
      let since = 0;
      follow = (dt) => {
        if ((since += dt) < 0.5) return;
        since = 0;
        void load(position.x, position.z);
      };
    }
    if (ctx.find('player') && ctx.find('fleet')) {
      // Kept in the repository, so that the game has them all and asks for nothing that may not be there.
      const places = import.meta.glob<Place>('../../../../assets/places/*.json', { eager: true, import: 'default' });
      const furniture: Parameters<typeof startOnFoot>[3] = (near, x, z) => mahalla?.boxes(near, x, z);
      onFoot = startOnFoot(ctx, crowd, ground, furniture, Object.values(places));
    }
    const winter = winterAt(ctx.params.get('season'), Date.now());
    others = startOthers(ctx, crowd, winter);
    const world = ctx.find('world');
    if (!world) return;
    // The box people of the prototype city give way to ours.
    for (const o of scene.children)
      if (o instanceof THREE.InstancedMesh && o.instanceMatrix.array === world.people.matrices) o.visible = false;
    // ?walkers=0 leaves the streets empty, ?hour=18 shows the city at that hour, ?day=feast or friday on such a day.
    const [radius, most] = AROUND[quality.tier];
    const asked = Number(ctx.params.get('walkers') ?? most);
    const hour = ctx.params.get('hour');
    // The traffic lights go by the server's clock, as team car's do; alone in the city by this device's.
    let offset = 0;
    let heard = false;
    const now = () => {
      const link = ctx.find('link');
      if (link && !heard) {
        heard = true;
        link.on('pong', (m) => {
          if (m.server > 1e12) offset = m.server - (m.at + Date.now()) / 2;
        });
      }
      return Date.now() + offset;
    };
    // In the streamed city only: the prototype has no residential streets of its own.
    if (ground && asked > 0)
      mahalla = startMahalla(scene, crowd, ground, ctx.stage.camera, {
        tier: quality.tier,
        hour: hour === null ? undefined : Number(hour),
        winter,
        now,
      });
    if (asked > 0)
      pedestrians = startPedestrians(scene, crowd, ground ?? world.streets, ctx.stage.camera, {
        radius,
        most: Math.min(asked, CAPACITY - 160),
        hour: hour === null ? undefined : Number(hour),
        day: (ctx.params.get('day') as Day | null) ?? undefined,
        winter,
        now,
        movers: movers(ctx, () => onFoot?.parked()),
      });
  },
  update(dt, ctx) {
    follow?.(dt);
    pedestrians?.(dt);
    mahalla?.update(dt);
    onFoot?.(dt);
    others?.();
    ctx.find('people')?.update(dt, ctx.stage.camera.position);
  },
};
export default people;
