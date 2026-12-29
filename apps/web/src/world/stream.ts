// Streams the tiles of the city around the camera and provides what driving needs from the logic files.
import { drawPath, type Layer, TILE, type TileId, tileBounds, tileKey } from '@uz3d/core';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readCity } from '../engine/city.ts';
// `director` is declared there
import type {} from '../engine/director.ts';
import type { Ctx } from '../engine/feature.ts';
import { groundMaterial, roadMaterial } from './asphalt.ts';
import { facadeMaterial } from './facades.ts';
import { groundDetail, groundPictures } from './ground.ts';
import { startPavilions } from './pavilions.ts';
import type { Instances, Mesh, World } from './prototype.ts';
import { distance, evict, plan, type View } from './select.ts';
import { startSigns } from './signboards.ts';
import { startStands } from './stands.ts';
import { startTrees } from './trees.ts';
import { createUploads } from './upload.ts';

const ASSETS = 'assets/';
const DRAWN = ['terrain', 'water', 'buildings', 'roads'] as const satisfies Layer[];
/** The ground first, the flat areas on it next, everything that stands on them after. */
const ORDER = { terrain: -2, water: -1, buildings: 0, roads: 0 };
/** Per tier: how early tiles are split, and how much graphics memory the city may hold, bytes. */
const TIERS = { low: [0.7, 250e6], mid: [1.3, 600e6], high: [1.6, 1500e6] } as const;
/** Two vertices and three indices a triangle; a wall's and a road's vertex also says what is drawn there. */
const BYTES_PER_TRIANGLE = { terrain: 76, water: 60, roads: 76, buildings: 76 };
const AT_ONCE = 6;
/** A tile that did not arrive is asked for again after this many seconds. */
const RETRY = 15;
/** A request that hangs would hold one of the few places for ever, milliseconds. */
const TIMEOUT = 20_000;
/**
 * The first picture waits only for the full-detail tiles this near where it is, metres. No other tile is fetched until it
 * is on screen, the coarse stand-ins neither: they are large and would be hidden at once.
 */
const NEAR = 300;
/** How far a coarse tile under the player is let down, metres. */
const LOWER = 3;

interface Loaded {
  group: THREE.Group;
  bytes: number;
  used: number;
}

export async function startStreaming(ctx: Ctx) {
  const { scene, camera, quality } = ctx.stage;
  const listed = await readCity();
  // The lamps of team art read where the props tiles are.
  ctx.provide('cityIndex', listed);
  // Unpacking off the main thread, so that a tile that arrives does not hold up a frame.
  MeshoptDecoder.useWorkers(2);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const uploads = createUploads();
  const get = async (path: string) => {
    const response = await fetch(ASSETS + path, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`${response.status} ${path}`);
    return response;
  };
  const materials: Record<(typeof DRAWN)[number], THREE.Material> = {
    terrain: ctx.stage.surface({ color: 0x8f8a74, roughness: 1 }),
    buildings: facadeMaterial(ctx.stage.surface({ vertexColors: true, roughness: 0.9 }), ctx.stage.day.dark),
    // Every flat area of pipeline/city comes in this layer: water, green ground, parking.
    water: ctx.stage.surface({ vertexColors: true, roughness: 0.9 }),
    roads: roadMaterial(ctx.stage.surface({ vertexColors: true, roughness: 0.95 }), quality.tier),
  };
  // The ground of a tile with squares, lawns or water painted into it; older cities have it in one colour.
  const painted = ctx.stage.surface({ vertexColors: true, roughness: 1 });
  // The newest cities have the roads and flat areas in the ground's own mesh, and no `roads` or `water` files.
  const ground = groundMaterial(ctx.stage.surface({ vertexColors: true, roughness: 0.95 }), quality.tier);
  const soil = groundDetail(ground);
  const materialOf = (layer: (typeof DRAWN)[number], geometry: THREE.BufferGeometry) => {
    if (layer !== 'terrain') return materials[layer];
    if (geometry.getAttribute('_layer')) return ground;
    return geometry.getAttribute('color') ? painted : materials.terrain;
  };
  // Drawn over the ground it lies on.
  Object.assign(materials.roads, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // The flat areas lie centimetres apart, too little for the depth buffer from afar: they are painted over the terrain
  // in the order of the file, lowest first, and leave the depth to the ground.
  Object.assign(materials.water, {
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    depthWrite: false,
  });
  const [detail, budget] = TIERS[quality.tier];
  const exists = (t: TileId) => listed.has('terrain', t);
  const loaded = new Map<string, Loaded>();
  const coming = new Map<string, Promise<void>>();
  /** When each tile that failed may be tried again. */
  const failed = new Map<string, number>();
  const resting = (key: string) => (failed.get(key) ?? 0) > clock;
  let wanted: TileId[] = [];
  let shown = new Set<string>();
  let clock = 0;
  let starting = true;

  /** Where the first picture is, and whether a tile is part of it. */
  let focus = { x: 0, z: 0 };
  const first = (t: TileId) => t.level === 0 && distance(t, focus.x, focus.z) < NEAR;

  async function load(t: TileId) {
    const key = tileKey(t);
    const { x, z } = tileBounds(t);
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    let bytes = 0;
    await Promise.all(
      DRAWN.map(async (layer) => {
        if (!listed.has(layer, t)) return;
        const file = await (await get(drawPath(layer, t, listed.version))).arrayBuffer();
        const gltf = await loader.parseAsync(file, '');
        gltf.scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.material = materialOf(layer, o.geometry);
          o.renderOrder = ORDER[layer];
          o.castShadow = layer === 'buildings' && t.level === 0;
          o.receiveShadow = t.level <= 1;
        });
        group.add(gltf.scene);
        bytes += listed.triangles(layer, t) * BYTES_PER_TRIANGLE[layer];
      }),
    );
    group.visible = false;
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      o.matrixAutoUpdate = false;
    });
    scene.add(group);
    // Behind the loading screen it all goes at once; later, frames are being drawn and take one mesh each.
    if (!starting) await uploads.add(group);
    loaded.set(key, { group, bytes, used: clock });
  }

  const unload = (key: string) => {
    const tile = loaded.get(key);
    if (!tile) return;
    scene.remove(tile.group);
    tile.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    loaded.delete(key);
  };

  function pump() {
    for (const t of wanted) {
      if (coming.size >= AT_ONCE) return;
      if (starting && !first(t)) continue;
      const key = tileKey(t);
      if (coming.has(key) || loaded.has(key) || resting(key)) continue;
      coming.set(
        key,
        load(t)
          .catch((e) => {
            // Not at once: a broken file would be fetched without a pause.
            failed.set(key, clock + RETRY);
            console.error(`tile ${key}`, e);
          })
          .finally(() => {
            coming.delete(key);
            pump();
          }),
      );
    }
  }

  const ahead = new THREE.Vector3();
  /** A weak device flies over a coarser city: the fine tiles passed in a second would only be downloaded. */
  const over = (up: number) => Math.max(0, up) * (quality.tier === 'low' ? 2.5 : 1);
  /** Where a film will take the camera, and what of it is still to come. */
  let soon: Parameters<NonNullable<World['ahead']>>[0];
  let later = 0;
  function refresh() {
    camera.getWorldDirection(ahead).setY(0).normalize();
    const view: View = {
      x: camera.position.x,
      z: camera.position.z,
      dx: ahead.x,
      dz: ahead.z,
      far: quality.far,
      detail,
      up: over(camera.position.y - ctx.stage.floor),
    };
    const next = plan(view, exists, (key) => loaded.has(key), shown);
    const then = soon && plan({ ...view, ...soon, up: over(soon.up) }, exists, (key) => loaded.has(key));
    // What it will see first comes before the far parts of what one sees now. Far away nobody sees one missing.
    const missing = (t: TileId) => !loaded.has(tileKey(t)) && !resting(tileKey(t));
    const opening = then?.load.filter((t) => distance(t, soon!.x, soon!.z) < 900 && missing(t)) ?? [];
    later = opening.length;
    const near = (t: TileId) => distance(t, view.x, view.z) < NEAR;
    wanted = then ? [...next.load.filter(near), ...opening, ...next.load, ...then.load] : next.load;
    shown = new Set(next.show.map(tileKey));
    for (const [key, tile] of loaded) {
      tile.group.visible = shown.has(key);
      if (tile.group.visible) tile.used = clock;
    }
    // Until the fine ground has come its coarse stand-in is drawn, which may lie a metre or two higher: it would cover the
    // car. Where one drives it is let down.
    for (const t of next.show) {
      const { group } = loaded.get(tileKey(t))!;
      const y = t.level > 0 && view.up! < 30 && distance(t, view.x, view.z) < 40 ? -LOWER : 0;
      if (group.position.y === y) continue;
      group.position.y = y;
      group.updateMatrix();
      group.updateMatrixWorld(true);
    }
    for (const key of evict(
      [...loaded].map(([key, t]) => [key, t.bytes, t.used]),
      new Set([...shown, ...next.keep, ...(then?.keep ?? [])]),
      budget,
    ))
      unload(key);
    pump();
  }

  const start = get(`city/${listed.version}/start.json`).then((r) => r.json() as Promise<Start>);
  // The loading screen shows how many of the first tiles have come (#wait progress, index.html). A tile that failed
  // counts too, or the bar would stand still for good. The last tenth is for the models, cars and people that come after.
  async function settle(x: number, z: number) {
    focus = { x, z };
    camera.position.set(x, 30, z);
    refresh();
    const bar = globalThis.document?.querySelector<HTMLProgressElement>('#wait progress');
    const left = () => wanted.filter((t) => first(t) && !resting(tileKey(t))).length;
    const all = left();
    let share = 0;
    while (left()) {
      await Promise.race(coming.values());
      refresh();
      share = Math.max(share, (0.9 * (all - left())) / all);
      // nothing has come yet: the bar keeps moving by itself, without a "0%"
      if (bar && share) bar.value = share;
    }
  }
  // shortcut: without `settleLater` driving may place the car a few hundred metres away, where detail arrives a moment
  // later.
  if (!ctx.find('settleLater')) await settle(0, 0);
  const city = startWorld(await start);
  city.start = listed.start;
  city.settled = async (x, z) => {
    if (!starting) {
      // Once frames are drawn the camera is the player's and the tiles round it come by themselves: only a wait.
      const [n, ix, iz] = [Math.ceil(NEAR / TILE), Math.floor(x / TILE), Math.floor(z / TILE)];
      const near: TileId[] = [];
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) {
          const t = { level: 0, ix: ix + i, iz: iz + j };
          if (distance(t, x, z) < NEAR && exists(t)) near.push(t);
        }
      const late = clock + RETRY; // the player may go on elsewhere meanwhile, and these never come
      while (clock < late && near.some((t) => !loaded.has(tileKey(t)) && !resting(tileKey(t))))
        await new Promise((next) => setTimeout(next, 100));
      return;
    }
    await settle(x, z);
    city.stats.tiles = loaded.size;
  };
  city.ahead = (at) => {
    soon = at;
    refresh();
    return () => later;
  };
  ctx.provide('world', city);
  city.stats.tiles = loaded.size;
  // The cars, people and landmarks of the first picture are still to come: the far tiles and the trees leave them the line.
  let trees: ((dt: number) => void) | undefined;
  let signs: (() => void) | undefined;
  let metro: (() => void) | undefined;
  let stands: ((dt: number) => void) | undefined;
  ctx.on('ready', () => {
    starting = false;
    pump();
    trees = startTrees(ctx, listed, ASSETS);
    signs = startSigns(ctx, ASSETS, listed.version);
    metro = startPavilions(ctx, ASSETS, listed.version);
    stands = startStands(ctx, listed, ASSETS);
    groundPictures(soil, ctx.stage.renderer, quality.tier, ASSETS).catch((e) => console.warn('ground atlas', e));
  });

  let since = 0;
  return (dt: number) => {
    // Behind the menu and the curtain before a film a held frame is not seen, and the film waits for its first picture.
    uploads.step(soon && !ctx.find('director')?.busy ? 6 : 1);
    trees?.(dt);
    signs?.();
    metro?.();
    stands?.(dt);
    clock += dt;
    since += dt;
    if (since < 0.2) return;
    since = 0;
    refresh();
    city.stats.tiles = loaded.size;
    city.stats.MB = Math.round([...loaded.values()].reduce((sum, t) => sum + t.bytes, 0) / 1e6);
  };
}

const nothing = (): Mesh => ({
  position: new Float32Array(),
  normal: new Float32Array(),
  color: new Float32Array(),
  index: new Uint32Array(),
});
const nobody = (): Instances => ({
  mesh: nothing(),
  matrices: new Float32Array(),
  colors: new Float32Array(),
  count: 0,
  x: 0,
  z: 0,
});

/** Walls, tree trunks and streets around the start, in city metres: `start.json` of pipeline/city. */
type Start = Pick<World, 'outlines' | 'trunks' | 'streets'>;

const startWorld = (start: Start): World => ({
  buildings: [],
  ground: nothing(),
  trees: [],
  cars: nobody(),
  people: nobody(),
  animate: () => {},
  stats: {},
  ...start,
});
