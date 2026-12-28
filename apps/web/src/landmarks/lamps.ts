// The lamps of the night. Where they stand comes from the city's `props` layer (team map): in a tile file, a set of
// points per kind, named as in KINDS, each point the foot of a post and its normal the way to the road. On a weak
// phone two draw calls light the whole street: the posts and the patches of light under them. No real lights.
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
 * avenue, and the dark lantern of parks and squares. `arm` is how far the light hangs from the post, `pool` the width
 * of the light on the ground, `low` how the road lamp's plain shape is stretched to stand for the kind on a weak phone.
 * `head` is the height its light comes from, `power` how strong (a road lamp is 1), `reach` how far it goes, metres.
 */
export const KINDS = {
  'lamp-road': {
    shape: 'road',
    size: 1,
    arms: [0],
    arm: 1.8,
    pool: 13,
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
    pool: 14,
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
    pool: 8,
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

const WARM = [1, 0.74, 0.44] as const;

/** A light for every arm of every lamp, for core: it lights road, walls, cars and people on mid and high. */
export function heads(lamps: Lamp[]): Light[] {
  return lamps.flatMap((lamp) => {
    const { arms, arm, head, power, reach } = KINDS[lamp.kind];
    return arms.map((side) => ({
      x: lamp.x + Math.sin(lamp.yaw + side) * arm,
      y: lamp.y + head,
      z: lamp.z + Math.cos(lamp.yaw + side) * arm,
      height: head,
      colour: WARM,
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
    parts.push(part(tube(0.18, 0.23, 0.7, 8, 0, false), STEEL));
    parts.push(part(tube(0.08, 0.14, 7.6, 8, 0.7), STEEL));
    const bend = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 8.3, 0),
      new THREE.Vector3(0, 9.05, 0.1),
      new THREE.Vector3(0, 8.9, 1.45),
    );
    parts.push(part(new THREE.TubeGeometry(bend, 6, 0.06, 5), STEEL));
    parts.push(part(new THREE.BoxGeometry(0.44, 0.14, 0.9).translate(0, 8.9, 1.8), STEEL));
    parts.push(part(new THREE.BoxGeometry(0.34, 0.06, 0.72).translate(0, 8.8, 1.83), GLASS, 1));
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
export function createStreet(plain: boolean, body: THREE.Material, dark: { value: number }, cap: number) {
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
  const light = new THREE.ShaderMaterial({
    uniforms: { dark },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: `varying vec2 vAt;
      void main() {
        vAt = position.xz * 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform float dark;
      varying vec2 vAt;
      void main() {
        // Bright under the head with a long soft tail, nothing left at the octagon's edge (0.85).
        float fall = max(0.0, (1.0 / (1.0 + 4.0 * dot(vAt, vAt)) - 0.227) / 0.773);
        gl_FragColor = vec4(vec3(1.0, 0.62, 0.28) * fall * dark * 0.8, 1.0);
      }`,
  });
  // Every blended pixel is paid for by a weak phone: an octagon has no dark corners, and the patch there is smaller.
  const pool = instanced(new THREE.CircleGeometry(0.5, 8).rotateX(-Math.PI / 2), light, cap * 2);
  const wide = plain ? 0.7 : 1;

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
    road.count = park.count = pool.count = 0;
    for (const lamp of lamps) {
      const kind = KINDS[lamp.kind];
      for (const side of kind.arms) {
        const yaw = lamp.yaw + side;
        const s = plain ? kind.low : [kind.size, kind.size, kind.size];
        add(kind.shape === 'road' ? road : park, lamp.x, lamp.y, lamp.z, yaw, s);
        // shortcut: the patch lies flat at the foot of the post, so a slope hides part of it; tilt it when the
        // tile says how the road falls there.
        const reach = plain && kind.shape === 'park' ? 0 : kind.arm;
        const [px, pz] = [lamp.x + Math.sin(yaw) * reach, lamp.z + Math.cos(yaw) * reach];
        add(pool, px, lamp.y + 0.12, pz, yaw, [kind.pool * wide, 1, kind.pool * wide]);
      }
    }
    for (const mesh of group.children as THREE.InstancedMesh[]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /** By day the patches are not drawn at all. */
  const night = () => {
    pool.visible = plain && pool.count > 0 && dark.value > 0.01;
  };
  return { group, pool, fill, night };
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
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(4.5, 3.0, 1.6) * vGlow * dark;',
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
  const street = createStreet(low, body, day.dark, low ? 250 : 700);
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
    street.night();
    if (since < 0.5) return;
    since = 0;
    const { x, z } = camera.position;
    reach(x, z);
    if (!stale && Math.hypot(x - last.x, z - last.y) < 5) return;
    stale = false;
    last.set(x, z);
    const near = nearest([...tiles.values()].flat(), x, z, far, low ? 250 : 700);
    street.fill(near);
    ctx.stage.lamps?.set('street', heads(near));
    street.night();
  };
}
