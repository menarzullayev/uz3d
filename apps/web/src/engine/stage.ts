// Renderer, camera, sun and the quality tier: the part every feature draws into.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';

export interface Quality {
  tier: Tier;
  shadow: number;
  /** Side of the square around the player that gets sharp shadows, metres. */
  shadowRange: number;
  far: number;
  pixelRatio: number;
  treeRange: number;
}
export const QUALITY: Record<Tier, Quality> = {
  low: { tier: 'low', shadow: 1024, shadowRange: 160, far: 1400, pixelRatio: 1.25, treeRange: 600 },
  mid: { tier: 'mid', shadow: 2048, shadowRange: 220, far: 2200, pixelRatio: 2, treeRange: 900 },
  high: { tier: 'high', shadow: 2048, shadowRange: 300, far: 3000, pixelRatio: 2, treeRange: 1200 },
};
export const SKY = [0.66, 0.78, 0.88] as const;
const SUN = [0.45, 0.8, 0.35] as const;

/** `?tier=` wins; otherwise a computer gets high, a phone with at least 6 GB gets mid, the rest low. */
export function chooseTier(params: URLSearchParams): Tier {
  const asked = params.get('tier');
  if (asked && asked in QUALITY) return asked as Tier;
  if (!matchMedia('(pointer:coarse)').matches) return 'high';
  return ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) >= 6 ? 'mid' : 'low';
}

export type SurfaceOptions = Pick<
  THREE.MeshStandardMaterialParameters,
  | 'color'
  | 'map'
  | 'vertexColors'
  | 'roughness'
  | 'roughnessMap'
  | 'normalMap'
  | 'normalScale'
  | 'side'
  | 'transparent'
  | 'opacity'
  | 'alphaTest'
  | 'emissive'
  | 'emissiveMap'
  | 'emissiveIntensity'
>;
export type Stage = ReturnType<typeof createStage>;
export function createStage(canvas: HTMLCanvasElement, tier: Tier) {
  const quality = QUALITY[tier];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false; // the shadow pass is counted too
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(...SKY);
  scene.fog = new THREE.Fog(new THREE.Color(...SKY), quality.far * 0.35, quality.far);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, quality.far);
  const sky = new THREE.HemisphereLight(new THREE.Color(0.75, 0.85, 1), new THREE.Color(0.35, 0.32, 0.27), 1.6);
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.95, 0.85), 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  const r = quality.shadowRange / 2;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 900 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.3;
  scene.add(sky, sun, sun.target);

  const ahead = new THREE.Vector3();
  let sharpness = 1;
  const stage = {
    canvas,
    quality,
    renderer,
    scene,
    camera,
    sky,
    sun,
    /** Where the sun is, unit vector. */
    sunDirection: new THREE.Vector3(...SUN).normalize(),
    /**
     * The material for walls, ground, trees and everything else that covers much of the screen. On a cheap phone it uses
     * the simple light formula without gloss: measured on a Redmi A5 that is 23 against 28 frames a second.
     * Metal, glass and paint need MeshStandardMaterial and should stay small on that tier.
     */
    surface(o: SurfaceOptions): THREE.Material {
      if (quality.tier !== 'low') return new THREE.MeshStandardMaterial(o);
      const { roughness: _r, roughnessMap: _rm, normalMap: _n, normalScale: _s, ...rest } = o;
      return new THREE.MeshLambertMaterial(rest);
    },
    /** 0..1 of the full pixel ratio, see pace.ts. */
    sharpen(scale: number) {
      sharpness = scale;
      stage.resize();
    },
    resize() {
      renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixelRatio) * sharpness);
      renderer.setSize(innerWidth, innerHeight, false);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    },
    render() {
      // The shadow square follows the view in whole steps, so shadow edges do not swim.
      camera
        .getWorldDirection(ahead)
        .setY(0)
        .normalize()
        .multiplyScalar(quality.shadowRange * 0.35);
      const step = (quality.shadowRange / quality.shadow) * 8;
      const x = Math.round((camera.position.x + ahead.x) / step) * step;
      const z = Math.round((camera.position.z + ahead.z) / step) * step;
      sun.target.position.set(x, 0, z);
      sun.position.copy(stage.sunDirection).multiplyScalar(420).add(sun.target.position);
      renderer.info.reset();
      renderer.render(scene, camera);
    },
    /** Waits until the graphics card has finished, for measuring. */
    finish() {
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    },
    counters: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
  stage.resize();
  addEventListener('resize', stage.resize);
  return stage;
}
