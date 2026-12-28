// The sky as a light: a small picture of it all around, from which every material takes what falls on it and what it
// mirrors. It is taken again when the sun has gone on a little, not in every frame.
import * as THREE from 'three';
import type { Day } from './day.ts';

/** How far the sun or the clouds go before a new picture: about half a minute of the city's day. */
const STEP = 0.02;

const near = (a: THREE.Color, b: THREE.Color) =>
  Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < STEP * 2;

export function createSkylight(renderer: THREE.WebGLRenderer, scene: THREE.Scene, day: Day) {
  const seen = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const eyes = new THREE.CubeCamera(0.1, 10, seen);
  const filter = new THREE.PMREMGenerator(renderer);
  let light: THREE.WebGLCubeRenderTarget | undefined;
  const last = new THREE.Vector3(Number.NaN); // so that the first picture is always taken
  let cover = 0;
  const haze = new THREE.Color();
  // The picture is lost with the graphics card's memory.
  renderer.domElement.addEventListener('webglcontextrestored', () => last.set(Number.NaN, 0, 0));
  return () => {
    if (last.distanceTo(day.air.toSun) + Math.abs(cover - day.cover.value) < STEP && near(haze, day.air.sky)) return;
    last.copy(day.air.toSun);
    cover = day.cover.value;
    haze.copy(day.air.sky);
    const shadows = renderer.shadowMap.needsUpdate;
    eyes.update(renderer, day.around);
    light = filter.fromCubemap(seen.texture, light);
    scene.environment = light.texture;
    renderer.shadowMap.needsUpdate = shadows;
  };
}
