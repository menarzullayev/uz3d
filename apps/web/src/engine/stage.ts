// Renderer, camera, sun and the quality tier: the part every feature draws into.
import type { Tier } from '@uz3d/core';
import * as THREE from 'three';
import { createDay } from './day.ts';
import { installFilm } from './grade.ts';
import { createLamps, installLamps } from './lamps.ts';
import { createPicture, type Effects, type Lens } from './picture.ts';
import { cheapShadows } from './shadow.ts';
import { airUniforms, installAir } from './shared.ts';
import { createSkylight } from './skylight.ts';
import { createFall } from './weather.ts';

export interface Quality {
  tier: Tier;
  shadow: number;
  /** Side of the square around the player that has shadows, metres; on the strong tiers how far ahead they go. */
  shadowRange: number;
  /** The shadow map is drawn again every so many frames; more than 1 only suits what stands still. */
  shadowEvery: number;
  far: number;
  pixelRatio: number;
  treeRange: number;
  /** What the strong tiers do with the finished picture; without it the materials draw straight to the screen. */
  effects?: Effects;
}
/** What `?tier=` may ask for. `ultra` takes the models and pictures of `high` and spends more on the light. */
export type Level = Tier | 'ultra';
export const QUALITY: Record<Level, Quality> = {
  low: { tier: 'low', shadow: 1024, shadowRange: 160, shadowEvery: 3, far: 1100, pixelRatio: 1.25, treeRange: 240 },
  mid: { tier: 'mid', shadow: 2048, shadowRange: 220, shadowEvery: 1, far: 2200, pixelRatio: 2, treeRange: 900 },
  high: {
    tier: 'high',
    shadow: 2048,
    shadowRange: 260,
    shadowEvery: 1,
    far: 3000,
    pixelRatio: 1.5,
    treeRange: 1200,
    effects: { corners: 9, share: 0.5, pixels: 2.1e6 },
  },
  ultra: {
    tier: 'high',
    shadow: 4096,
    shadowRange: 380,
    shadowEvery: 1,
    far: 3000,
    pixelRatio: 2,
    treeRange: 1600,
    effects: { corners: 16, share: 1, pixels: 8.3e6 },
  },
};
/** The sky over the roofs at noon, for what is painted once and for all. */
export const SKY = [0.66, 0.78, 0.88] as const;

/** Graphics cards of a computer that have the strength for everything. */
const STRONG = /\b(RTX|GTX 1[06][678]0|RX [5-9]\d00|Radeon Pro|Arc A[57]|Apple M\d)/i;
/** The graphics card by its own name, where the browser tells it. */
function cardOf(): string {
  const gl = document.createElement('canvas').getContext('webgl2');
  const told = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(told ? told.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** `?tier=` wins; otherwise a computer gets high, or ultra by its card, a phone with at least 6 GB mid, the rest low. */
export function chooseTier(params: URLSearchParams, card = cardOf): Level {
  const asked = params.get('tier');
  if (asked && asked in QUALITY) return asked as Level;
  if (!matchMedia('(pointer:coarse)').matches) return STRONG.test(card()) ? 'ultra' : 'high';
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
let ready = false;
export function createStage(canvas: HTMLCanvasElement, level: Level) {
  const quality = QUALITY[level];
  const low = quality.tier === 'low';
  if (!ready) {
    ready = true;
    installFilm(THREE);
    installAir(THREE);
    if (low) cheapShadows(THREE.ShaderChunk);
    installLamps(THREE, low);
  }
  const { effects } = quality;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !effects, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.info.autoReset = false; // the shadow pass is counted too
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, quality.far);
  const day = createDay(scene, quality);
  const { sun } = day;
  const picture = effects && createPicture(renderer, effects);
  // The weak tier's simple materials know no picture of the sky: a light from above and below stands for it.
  const skylight = low ? undefined : createSkylight(renderer, scene, day);
  day.sky.visible = low;
  const lamps = createLamps(renderer, low);
  const falling = createFall(quality.tier, day.air.sky);
  scene.add(falling.group);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  if ('target' in sun) {
    const r = quality.shadowRange / 2;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 900 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.3;
  } else {
    sun.shadow.camera.far = quality.shadowRange;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.12;
  }

  const ahead = new THREE.Vector3();
  let sharpness = 1;
  let frames = 0;
  let drawn = performance.now() / 1000;
  const stage = {
    canvas,
    quality,
    renderer,
    scene,
    camera,
    /** The time of day and all light of the city. */
    day,
    /** The street lamps, whose light falls on everything. */
    lamps,
    /** Height of the ground the player is on: the shadow square lies there, also on the hills. */
    floor: 0,
    /** How fast it feels, 0 to 1: the sides of the picture stream past. Only on the strong tiers, and by `fx.on('blur')`. */
    rush: 0,
    /** What a team makes of the city's light before the film (picture.ts). Only on the strong tiers. */
    lens: undefined as Lens | undefined,
    /**
     * The material for walls, ground, trees and everything else that covers much of the screen. On a cheap phone it uses
     * the simple light formula without gloss: measured on a Redmi A5 that is 23 against 28 frames a second.
     * Metal, glass and paint need MeshStandardMaterial and should stay small on that tier.
     */
    surface(o: SurfaceOptions): THREE.Material {
      if (!low) return new THREE.MeshStandardMaterial(o);
      const { roughness: _r, roughnessMap: _rm, normalMap: _n, normalScale: _s, ...rest } = o;
      return new THREE.MeshLambertMaterial(rest);
    },
    /** 0..1 of the full pixel ratio, see pace.ts. */
    sharpen(scale: number) {
      sharpness = scale;
      stage.resize();
    },
    resize() {
      const ratio = Math.min(devicePixelRatio, quality.pixelRatio);
      const most = effects ? Math.sqrt(effects.pixels / (innerWidth * innerHeight)) : ratio;
      renderer.setPixelRatio(Math.min(ratio, most) * sharpness);
      renderer.setSize(innerWidth, innerHeight, false);
      picture?.resize(canvas.width, canvas.height);
      camera.aspect = innerWidth / innerHeight;
      // Held upright, the thumbs' controls cover the bottom of a touch screen: the picture moves up by about their
      // height, so that one's own car stands in the free middle.
      if (innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches)
        camera.setViewOffset(innerWidth, innerHeight, 0, Math.round(innerHeight * 0.12), innerWidth, innerHeight);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
    },
    render() {
      if ('target' in sun) {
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
      } else sun.position.copy(day.toLight); // it follows the view by itself
      // Between two drawings the map keeps the matrix it was drawn with, so the shadows stay in their places.
      if (frames++ % quality.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
      renderer.info.reset();
      const seconds = performance.now() / 1000;
      day.step(Math.min(seconds - drawn, 0.5), seconds);
      drawn = seconds;
      falling.show(day.weather);
      renderer.toneMappingExposure = day.exposure;
      skylight?.();
      lamps.follow(
        camera.position.x,
        stage.floor,
        camera.position.z,
        // snow throws back far more than asphalt, and the eye narrows
        3 * THREE.MathUtils.smoothstep(day.dark.value, 0.3, 0.8) * (1 - 0.6 * airUniforms.air.value.z),
      );
      // A page that draws into parts of the screen (the sheet of models) draws straight there.
      if (picture && !renderer.getScissorTest())
        picture.render(scene, camera, day.air, seconds, stage.rush, stage.lens);
      else renderer.render(scene, camera);
    },
    /**
     * Builds the shaders of everything in the scene beside the main thread. Left to the first frame they hold it up, for
     * seconds on a weak phone. What is not ready by `most` ms, or never on a card that was lost, is left to that frame.
     */
    async compile(most = 5000) {
      // They depend on what the first frame will have: the picture of the sky, and what is drawn into.
      skylight?.();
      renderer.setRenderTarget(picture?.target ?? null);
      const built = [renderer.compileAsync(scene, camera), picture?.prepare()];
      renderer.setRenderTarget(null);
      await Promise.race([Promise.all(built), new Promise((late) => setTimeout(late, most))]);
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
