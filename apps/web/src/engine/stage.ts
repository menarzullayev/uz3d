// Renderer, camera, sun and the quality tier: the part every feature draws into.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { createDay } from './day.ts';
import { cheapShadows } from './shadow.ts';

export interface Quality {
  tier: Tier;
  shadow: number;
  /** Side of the square around the player that gets sharp shadows, metres. */
  shadowRange: number;
  /** The shadow map is drawn again every so many frames; more than 1 only suits what stands still. */
  shadowEvery: number;
  far: number;
  pixelRatio: number;
  treeRange: number;
}
export const QUALITY: Record<Tier, Quality> = {
  low: { tier: 'low', shadow: 1024, shadowRange: 160, shadowEvery: 3, far: 1100, pixelRatio: 1.25, treeRange: 240 },
  mid: { tier: 'mid', shadow: 2048, shadowRange: 220, shadowEvery: 1, far: 2200, pixelRatio: 2, treeRange: 900 },
  high: { tier: 'high', shadow: 2048, shadowRange: 300, shadowEvery: 1, far: 3000, pixelRatio: 2, treeRange: 1200 },
};
/** The sky over the roofs at noon, for what is painted once and for all. */
export const SKY = [0.66, 0.78, 0.88] as const;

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
  if (tier === 'low') cheapShadows(THREE.ShaderChunk);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false; // the shadow pass is counted too
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, quality.far);
  const day = createDay(scene, quality);
  const { sun } = day;
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  const r = quality.shadowRange / 2;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 900 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.3;

  const ahead = new THREE.Vector3();
  let sharpness = 1;
  let frames = 0;
  const stage = {
    canvas,
    quality,
    renderer,
    scene,
    camera,
    /** The time of day and all light of the city. */
    day,
    /** Height of the ground the player is on: the shadow square lies there, also on the hills. */
    floor: 0,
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
      // Held upright, the thumbs' controls cover the bottom of a touch screen: the picture moves up by about their
      // height, so that one's own car stands in the free middle.
      if (innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches)
        camera.setViewOffset(innerWidth, innerHeight, 0, Math.round(innerHeight * 0.15), innerWidth, innerHeight);
      else camera.clearViewOffset();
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
      sun.target.position.set(x, Math.round(stage.floor / step) * step, z);
      sun.position.copy(day.toLight).multiplyScalar(420).add(sun.target.position);
      // Between two drawings the map keeps the matrix it was drawn with, so the shadows stay in their places.
      if (frames++ % quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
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
