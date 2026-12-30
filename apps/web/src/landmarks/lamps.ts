// The lamps of the night. Where they stand comes from the city's `props` layer (team map): in a tile file, a set of
// points per kind, named as in KINDS, each point the foot of a post and its normal the way to the road. On a weak
// phone one draw call stands them all along the street. Their light is core's (engine/lamps.ts).
import { type CityIndex, drawPath, parseTileKey, TILE, tileBounds, tileKey } from '@uz3d/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ctx } from '../engine/feature.ts';
import type { Lamp as Light } from '../engine/lamps.ts';

/** Milliseconds before a file that failed is asked for again. */
const RETRY = 10_000;
type Shape = 'road' | 'park';
/**
 * The posts of Tashkent: the grey road lamp with its arm over the street, the same with two arms in the middle of an
 * avenue, and the dark lantern of parks and squares. `arm` is how far the light hangs from the post, `low` how
 * the road lamp's plain shape is stretched to stand for the kind on a weak phone.
 * `head` is the height its light comes from, `power` how strong (a road lamp is 1), `reach` how far it goes, metres.
 */
export const KINDS = {
  'lamp-road': {
    shape: 'road',
    size: 1,
    arms: [0],
    arm: 1.8,
    low: [1, 1, 1],
    head: 8.8,
    power: 1,
    reach: 30,
  },
  'lamp-avenue': {
    shape: 'road',
    size: 1.15,
    arms: [0, Math.PI],
    arm: 2.07,
    low: [1, 1.15, 1],
    head: 10.1,
    power: 1,
    reach: 30,
  },
  'lamp-park': {
    shape: 'park',
    size: 1,
    arms: [0],
    arm: 0,
    low: [1.4, 0.45, 0.45],
    head: 3.6,
    power: 0.6,
    reach: 16,
  },
} as const;
export type Kind = keyof typeof KINDS;
export interface Lamp {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  /** Which way the arm reaches, radians from +z. */
  yaw: number;
}

/** The city's streets have white lamps now, its parks and squares the old warm ones. */
const WHITE = [1, 0.88, 0.74] as const;
const WARM = [1, 0.74, 0.44] as const;

/** A light for every arm of every lamp, for core: it lights road, walls, cars and people on mid and high. */
export function heads(lamps: Lamp[]): Light[] {
  return lamps.flatMap((lamp) => {
    const { shape, arms, arm, head, power, reach } = KINDS[lamp.kind];
    return arms.map((side) => ({
      x: lamp.x + Math.sin(lamp.yaw + side) * arm,
      y: lamp.y + head,
      z: lamp.z + Math.cos(lamp.yaw + side) * arm,
      height: head,
      colour: shape === 'park' ? WARM : WHITE,
      power,
      reach,
    }));
  });
}

const STEEL = '#8b9298';
const GLASS = '#e8e2cf';
const IRON = '#27392f';

function part(geometry: THREE.BufferGeometry, colour: string, glow = 0) {
  geometry.deleteAttribute('uv');
  const count = geometry.getAttribute('position').count;
  const c = new THREE.Color(colour);
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  return geometry;
}
const tube = (top: number, bottom: number, height: number, sides: number, y: number, open = true) =>
  new THREE.CylinderGeometry(top, bottom, height, sides, 1, open).translate(0, y + height / 2, 0);

/** One post, its foot at the origin and its arm towards +z. `plain` is the shape of the weak phone. */
export function post(shape: Shape, plain: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  if (plain) {
    parts.push(part(tube(0.09, 0.15, 8.8, 3, 0), STEEL));
    parts.push(
      part(
        tube(0.06, 0.06, 1.6, 3, -0.8)
          .rotateX(Math.PI / 2)
          .translate(0, 8.75, 0.8),
        STEEL,
      ),
    );
    parts.push(part(new THREE.BoxGeometry(0.42, 0.18, 0.85).translate(0, 8.78, 1.8), GLASS, 1));
  } else if (shape === 'road') {
    // The foot with its bolted plate and the little door to the wires, then the mast, with a collar where it is joined.
    parts.push(part(new THREE.BoxGeometry(0.52, 0.05, 0.52).translate(0, 0.025, 0), STEEL));
    parts.push(part(tube(0.17, 0.21, 1.25, 8, 0.05, false), STEEL));
    parts.push(part(new THREE.BoxGeometry(0.15, 0.42, 0.03).translate(0, 0.75, 0.185), IRON));
    parts.push(part(tube(0.115, 0.17, 0.12, 8, 1.3), STEEL));
    parts.push(part(tube(0.075, 0.115, 6.9, 10, 1.4), STEEL));
    parts.push(part(tube(0.1, 0.1, 0.14, 8, 8.18, false), STEEL));
    const bend = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, 8.3, 0),
      new THREE.Vector3(0, 8.85, 0.02),
      new THREE.Vector3(0, 8.98, 0.55),
      new THREE.Vector3(0, 8.95, 1.42),
    );
    parts.push(part(new THREE.TubeGeometry(bend, 8, 0.05, 5), STEEL));
    // The head: a flat body that grows thinner to its end, cooling ribs on its back, the glass under it.
    const body = new THREE.CylinderGeometry(0.2, 0.27, 0.95, 4, 1).rotateY(Math.PI / 4).rotateX(Math.PI / 2);
    parts.push(part(body.scale(1, 0.32, 1).translate(0, 8.94, 1.82), STEEL));
    for (let i = 0; i < 2; i++)
      parts.push(part(new THREE.BoxGeometry(0.24, 0.05, 0.05).translate(0, 9.01, 1.52 + i * 0.16), IRON));
    parts.push(part(new THREE.BoxGeometry(0.27, 0.03, 0.62).translate(0, 8.872, 1.86), GLASS, 1));
  } else {
    parts.push(part(tube(0.13, 0.19, 0.45, 8, 0, false), IRON));
    parts.push(part(tube(0.055, 0.085, 2.9, 8, 0.45), IRON));
    parts.push(part(tube(0.25, 0.15, 0.5, 6, 3.35, false), GLASS, 1));
    parts.push(part(new THREE.ConeGeometry(0.36, 0.26, 6).translate(0, 3.98, 0), IRON));
    parts.push(part(new THREE.SphereGeometry(0.07, 6, 4).translate(0, 4.16, 0), IRON));
  }
  const whole = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return whole;
}

/** The lamps of a tile file whose north-west corner is at x0, z0. */
export function lampsOf(root: THREE.Object3D, x0: number, z0: number) {
  const out: Lamp[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Points) || !Object.hasOwn(KINDS, o.name)) return;
    const at = o.geometry.getAttribute('position');
    const way = o.geometry.getAttribute('normal');
    for (let i = 0; i < at.count; i++)
      out.push({
        kind: o.name as Kind,
        x: at.getX(i) + x0,
        y: at.getY(i),
        z: at.getZ(i) + z0,
        yaw: way ? Math.atan2(way.getX(i), way.getZ(i)) : 0,
      });
  });
  return out;
}

/** The `cap` nearest lamps within `far` of a point. */
export function nearest(lamps: Iterable<Lamp>, x: number, z: number, far: number, cap: number) {
  const near: [number, Lamp][] = [];
  for (const lamp of lamps) {
    const d = (lamp.x - x) ** 2 + (lamp.z - z) ** 2;
    if (d < far * far) near.push([d, lamp]);
  }
  return near
    .sort((a, b) => a[0] - b[0])
    .slice(0, cap)
    .map(([, lamp]) => lamp);
}

/** The instanced meshes and the filling of them; nothing here needs a browser. */
export function createStreet(plain: boolean, body: THREE.Material, cap: number) {
  const group = new THREE.Group();
  group.name = 'lamps';
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    // The instances stand all around: a sphere around one of them says nothing.
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  };
  // An avenue lamp is two road lamps back to back.
  const road = instanced(post('road', plain), body, cap * 2);
  const park = plain ? road : instanced(post('park', plain), body, cap);
  const matrix = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const add = (mesh: THREE.InstancedMesh, x: number, y: number, z: number, yaw: number, s: readonly number[]) => {
    turn.setFromAxisAngle(up, yaw);
    mesh.setMatrixAt(mesh.count++, matrix.compose(at.set(x, y, z), turn, size.set(s[0], s[1], s[2])));
  };
  function fill(lamps: Lamp[]) {
    road.count = park.count = 0;
    for (const lamp of lamps) {
      const kind = KINDS[lamp.kind];
      for (const side of kind.arms) {
        const yaw = lamp.yaw + side;
        const s = plain ? kind.low : [kind.size, kind.size, kind.size];
        add(kind.shape === 'road' ? road : park, lamp.x, lamp.y, lamp.z, yaw, s);
      }
    }
    for (const mesh of group.children as THREE.InstancedMesh[]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  return { group, fill };
}

/** The windows of the posts shine as the city grows dark. */
export function glowing(material: THREE.Material, dark: { value: number }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dark = dark;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float dark; varying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(4.3, 3.5, 2.5) * vGlow * dark;',
      );
  };
  return material;
}

/** Stands the lamps of the tiles round the camera; returns what to call every frame. */
export function startLamps(ctx: Ctx, assets = 'assets/') {
  const { scene, camera, quality, day } = ctx.stage;
  const low = quality.tier === 'low';
  const far = low ? 150 : 300;
  const body = glowing(ctx.stage.surface({ vertexColors: true, roughness: 0.6 }), day.dark);
  const street = createStreet(low, body, low ? 250 : 700);
  scene.add(street.group);
  const loader = new GLTFLoader();
  const tiles = new Map<string, Lamp[]>();
  const coming = new Set<string>();
  /** When each tile file that failed may be tried again. */
  const later = new Map<string, number>();
  /** The world's own list of the city's tiles, once it has read it. */
  let listed: CityIndex | undefined;
  let stale = false;

  async function load(key: string, version: string) {
    const t = parseTileKey(key);
    const response = await fetch(assets + drawPath('props', t, version), { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${response.status} props ${key}`);
    const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
    const { x, z } = tileBounds(t);
    tiles.set(key, lampsOf(gltf.scene, x, z));
    stale = true;
  }

  function reach(px: number, pz: number) {
    listed ??= ctx.find('cityIndex');
    if (!listed) return;
    // Nearest first: the lamps one stands under do not wait for those across the district.
    const near: [number, string][] = [];
    for (let ix = Math.floor((px - far) / TILE); ix <= Math.floor((px + far) / TILE); ix++)
      for (let iz = Math.floor((pz - far) / TILE); iz <= Math.floor((pz + far) / TILE); iz++) {
        const t = { level: 0, ix, iz };
        const key = tileKey(t);
        if (listed.has('props', t)) near.push([Math.hypot((ix + 0.5) * TILE - px, (iz + 0.5) * TILE - pz), key]);
      }
    for (const [, key] of near.sort((a, b) => a[0] - b[0])) {
      if (coming.size >= 2) break;
      if (tiles.has(key) || coming.has(key) || (later.get(key) ?? 0) > performance.now()) continue;
      coming.add(key);
      load(key, listed.version)
        .catch((e) => {
          later.set(key, performance.now() + RETRY);
          console.error(`props ${key}`, e);
        })
        .finally(() => coming.delete(key));
    }
    for (const key of tiles.keys()) {
      const { x, z, size } = tileBounds(parseTileKey(key));
      if (Math.hypot(x + size / 2 - px, z + size / 2 - pz) > far + 2 * size) tiles.delete(key);
    }
  }

  let since = Infinity;
  const last = new THREE.Vector2(Infinity, Infinity);
  return (dt: number) => {
    since += dt;
    if (since < 0.5) return;
    since = 0;
    const { x, z } = camera.position;
    reach(x, z);
    if (!stale && Math.hypot(x - last.x, z - last.y) < 5) return;
    stale = false;
    last.set(x, z);
    const near = nearest([...tiles.values()].flat(), x, z, far, low ? 250 : 700);
    street.fill(near);
    ctx.stage.lamps.set('street', heads(near));
  };
}
