// People of the city. Service `people`: add, move and remove characters (the player on foot, pedestrians).
import type { Key } from '@uz3d/i18n';
import * as THREE from 'three';
import type { Day } from '../../../game/src/life/walkers.ts';
import type { Feature } from '../engine/feature.ts';
import { followTiles } from '../vehicles/tiles.ts';
import { startAnimals } from './animals.ts';
import { startBazaar } from './bazaar.ts';
import { startCompany } from './company.ts';
import { type Crowd, createCrowd, loadModel, peopleFile } from './crowd.ts';
import { movers } from './dodge.ts';
import { startFestive } from './festive.ts';
import { createGround } from './ground.ts';
import { startGuides } from './guides.ts';
import { partOf, rigsOf, startHero, withPhone } from './hero.ts';
import { lookFor, winterAt } from './looks.ts';
import { startMahalla } from './mahalla.ts';
import { startNard } from './nard-window.ts';
import { startNavruz } from './navruz.ts';
import { chosen, startOnFoot } from './onfoot.ts';
import { startOthers } from './others.ts';
import { AROUND, startPedestrians } from './pedestrians.ts';
import { startPhoto } from './photo.ts';
import { type Place, porchesOf } from './places.ts';
import { startPlov } from './plov-window.ts';
import { props } from './props.ts';
import { type Game, startTalk } from './talk.ts';
import { startWatchers } from './watchers.ts';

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
let bazaar: ReturnType<typeof startBazaar> | undefined;
let festive: ReturnType<typeof startFestive> | undefined;
let navruz: ReturnType<typeof startNavruz> | undefined;
let watching: ReturnType<typeof startWatchers> | undefined;
let guides: ReturnType<typeof startGuides> | undefined;
let talk: ((dt: number) => void) | undefined;
let follow: ((dt: number) => void) | undefined;
let animals: ReturnType<typeof startAnimals> | undefined;
/** Of the first scene. */
let parts: ReturnType<typeof partOf>[] = [];

export const people: Feature = {
  name: 'people',
  late: true,
  // After the car, so that on foot the camera and `player` are the person's.
  after: ['world', 'vehicles'],
  async start(ctx) {
    const { scene, quality } = ctx.stage;
    const winter = winterAt(ctx.params.get('season'), Date.now());
    let crowd: Crowd;
    let rigs: ReturnType<typeof rigsOf> | undefined;
    let company: ReturnType<typeof startCompany> | undefined;
    try {
      const material = ctx.stage.surface({ roughness: 0.85 });
      let model = await loadModel(ctx.stage.renderer, peopleFile(quality.tier));
      if (ctx.find('scene')?.place && ctx.find('player') && ctx.find('fleet')) {
        rigs = rigsOf(model);
        model = withPhone(model, rigs);
      }
      crowd = createCrowd(model, CAPACITY, quality.tier, material);
    } catch (e) {
      // A crowd must never be the reason that nobody can drive.
      console.error(`people: ${peopleFile(quality.tier)}.glb did not load, the city runs without people: ${e}`);
      return;
    }
    scene.add(crowd.mesh);
    ctx.stage.renderer.domElement.addEventListener('webglcontextrestored', crowd.restored);
    ctx.provide('people', crowd);
    // Before all the others: the first scene waits for its hero.
    if (rigs) {
      const kind = chosen(ctx.params);
      const hero = startHero(ctx, crowd, rigs, kind && lookFor(1, kind, winter));
      company = startCompany(ctx, crowd, { winter, movers: movers(ctx, () => onFoot?.parked()) });
      parts = [partOf('hero', hero), partOf('company', company)];
    }
    // Kept in the repository, so that the game has them all and asks for nothing that may not be there.
    const places = Object.values(
      import.meta.glob<Place>('../../../../assets/places/*.json', { eager: true, import: 'default' }),
    );
    // The streamed city has real ground. The tiles are followed as the car's physics follows them, around the camera.
    const ground = ctx.params.get('world') === 'tiles' ? createGround(porchesOf(places)) : undefined;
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
      const furniture: Parameters<typeof startOnFoot>[3] = (near, x, z) => mahalla?.boxes(near, x, z);
      onFoot = startOnFoot(ctx, crowd, ground, furniture, places, (x, z) => mahalla?.children(x, z) ?? false);
    }
    others = startOthers(ctx, crowd, winter, (x, z) => mahalla?.children(x, z) ?? false);
    const world = ctx.find('world');
    if (!world) return;
    // The box people of the prototype city give way to ours.
    for (const o of scene.children)
      if (o instanceof THREE.InstancedMesh && o.instanceMatrix.array === world.people.matrices) o.visible = false;
    // ?walkers=0 leaves the streets empty, ?day=feast or friday shows such a day; the hour is the city's (`?hour=18`).
    const [radius, most] = AROUND[quality.tier];
    const asked = Number(ctx.params.get('walkers') ?? most);
    // The server's clock, as the traffic lights go; a page with no clock of its own, as the bench, by the device's.
    const now = ctx.find('now') ?? Date.now;
    const hour = () => ctx.stage.day.hour;
    // In the streamed city only: the prototype has no residential streets of its own.
    if (ground && asked > 0)
      mahalla = startMahalla(scene, crowd, ground, ctx.stage.camera, {
        tier: quality.tier,
        hour,
        winter,
        now,
        movers: movers(ctx, () => onFoot?.parked()),
        stands: (x, z, far) => ctx.find('stands')?.near(x, z, far) ?? [],
      });
    // ?bazaar=0 leaves Chorsu's market empty, to see what its people cost.
    if (ground && ctx.params.get('bazaar') !== '0')
      bazaar = startBazaar(crowd, ground.floor, ctx.stage.camera, {
        tier: quality.tier,
        hour,
        winter,
        movers: movers(ctx, () => onFoot?.parked()),
        stands: (x, z, far) => ctx.find('stands')?.near(x, z, far) ?? [],
      });
    const prop = props(quality.tier);
    if (ground)
      festive = startFestive(scene, crowd, ctx.stage.camera, {
        tier: quality.tier,
        winter,
        show: () => ctx.find('fx')?.show('wedding'),
        floor: ground.floor,
        particles: ctx.find('fx')?.calm ? undefined : ctx.find('particles'),
        volume: () => ctx.find('sound')?.volume ?? 0.7,
        movers: movers(ctx, () => onFoot?.parked()),
        material: ctx.stage.surface({ vertexColors: true, roughness: 0.8 }),
        prop,
        lamps: ctx.stage.lamps,
      });
    if (ground)
      navruz = startNavruz(scene, crowd, ctx.stage.camera, {
        tier: quality.tier,
        winter,
        show: () => ctx.find('fx')?.show('navruz'),
        floor: ground.floor,
        particles: ctx.find('fx')?.calm ? undefined : ctx.find('particles'),
        volume: () => ctx.find('sound')?.volume ?? 0.7,
        movers: movers(ctx, () => onFoot?.parked()),
        material: ctx.stage.surface({ vertexColors: true, roughness: 0.8 }),
        prop,
        lamps: ctx.stage.lamps,
      });
    if (ground)
      watching = startWatchers(scene, crowd, ctx.stage.camera, {
        tier: quality.tier,
        winter,
        show: (kind) => ctx.find('fx')?.show(kind),
        floor: ground.floor,
        movers: movers(ctx, () => onFoot?.parked()),
      });
    // ?animals=0 leaves them out, to see what the city costs without.
    if (ground && ctx.params.get('animals') !== '0')
      animals = startAnimals(scene, ground, ctx.stage.camera, {
        tier: quality.tier,
        hour,
        movers: movers(ctx, () => onFoot?.parked()),
        material: () => ctx.stage.surface({ roughness: 0.9, vertexColors: true }),
        led: company?.birds,
      });
    // In the streamed city only: they stand at its places.
    if (ground) guides = startGuides(crowd, places, ctx.stage.camera, ground.floor, winter);
    if (ground) {
      const t = (key: Key) => ctx.find('i18n')?.t(key) ?? key;
      const games: Partial<Record<Exclude<Game, 'photo'>, () => void>> = {};
      let photo: ReturnType<typeof startPhoto> | undefined;
      talk = startTalk(
        () => ctx.find('player'),
        () => [...(mahalla?.speakers() ?? []), ...guides!.speakers()],
        t,
        () => ctx.find('sound')?.volume ?? 0.7,
        // A window is made when its game is first asked for.
        (game, other) => {
          if (game === 'photo') (photo ??= startPhoto(ctx, t, () => onFoot?.body()))(other);
          else (games[game] ??= game === 'nard' ? startNard(t) : startPlov(t))();
        },
      );
    }
    if (asked > 0)
      pedestrians = startPedestrians(scene, crowd, ground ?? world.streets, ctx.stage.camera, {
        radius,
        most: Math.min(asked, CAPACITY - 160),
        taken: () =>
          (bazaar?.people.length ?? 0) +
          (festive?.people.length ?? 0) +
          (navruz?.people.length ?? 0) +
          (watching?.count() ?? 0),
        hour,
        lively: company?.lively,
        lit: places.flatMap((place) => place.doors.map((door) => door.street)),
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
    bazaar?.update(dt);
    festive?.update(dt);
    navruz?.update(dt);
    watching?.update(dt);
    guides?.update();
    talk?.(dt);
    animals?.update(dt);
    onFoot?.(dt);
    others?.();
    for (const part of parts) part.update(dt);
    ctx.find('people')?.update(dt, ctx.stage.camera.position);
  },
};
export default people;
