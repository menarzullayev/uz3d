// Chorsu, the first place a visitor looks at. Up close the cap has glazed tiles and an ornament band, the white has
// courses of stone and the glass its frames; after dark the arches are lit from their feet, the cap is washed in
// turquoise and the name over the doors shines. All in the model's own material: no triangle, no draw call more.
// The square round it gets parasols, stalls, benches and lamps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const VERTEX_HEAD = 'uniform vec3 domeAt; varying vec3 vDome;';
const FRAGMENT_HEAD = `uniform float domeDark; varying vec3 vDome;
float domeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

/** Every part is told by the colour the model's maker gave it (pipeline/assets/make/chorsu.mjs), in linear light. */
const PATTERN = `#include <color_fragment>
  vec3 paint = diffuseColor.rgb;
  float tile = step(0.25, paint.g) * (1.0 - step(0.2, paint.r));
  float stone = step(0.6, paint.r) * step(0.6, paint.b);
  float glass = step(0.1, paint.b) * (1.0 - step(0.22, paint.b)) * (1.0 - step(0.08, paint.r));
  float pane = step(0.25, paint.r) * (1.0 - step(0.45, paint.r)) * step(0.6, paint.b);
  float turn = atan(vDome.x, vDome.z);
  // Frames of the glass wall: every 1.4 m round it and 1.9 m up.
  vec2 frames = vec2(turn * 30.4, vDome.y / 1.9);
  vec2 inFrame = abs(fract(frames) - 0.5);
  float frame = max(step(0.45, inFrame.x), step(0.46, inFrame.y));
  diffuseColor.rgb *= 1.0 - 0.6 * glass * frame;
  // What is finer than a pixel is left flat rather than left to flicker. Derivatives are taken here, outside the
  // branches: inside one that differs between neighbouring pixels they are not defined.
  vec2 cap = vec2(turn * 40.0, atan((vDome.y - 9.8) / 21.0, length(vDome.xz) / 43.8) * 32.0) / 0.8;
  vec2 q = vec2(cap.x + cap.y, cap.x - cap.y);
  vec2 band = vec2(turn * 40.0 / 2.4, (vDome.y - 10.4) / 2.4);
  float tileFine = max(fwidth(q.x), fwidth(q.y)), bandFine = fwidth(band.x), courseFine = fwidth(vDome.y / 0.6);
  if (tile > 0.5 && vDome.y > 9.0) {
    vec2 f = fract(q);
    float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    vec3 glaze = paint * (0.78 + 0.45 * domeHash(floor(q))) * mix(0.55, 1.0, smoothstep(0.02, 0.1, edge));
    diffuseColor.rgb = mix(paint, glaze, 1.0 - smoothstep(0.35, 0.9, tileFine));
    // The band round the foot of the cap: white eight-pointed stars with a blue heart between gold lines.
    if (band.y > 0.0 && band.y < 1.0) {
      vec2 c = fract(band) - 0.5;
      float star = max(step(max(abs(c.x), abs(c.y)), 0.29), step(abs(c.x) + abs(c.y), 0.41));
      float heart = step(abs(c.x) + abs(c.y), 0.17);
      vec3 work = mix(vec3(0.015, 0.09, 0.22), vec3(0.72, 0.7, 0.6), star);
      work = mix(work, vec3(0.015, 0.09, 0.22), heart);
      work = mix(work, vec3(0.62, 0.42, 0.08), step(0.43, abs(c.y)));
      diffuseColor.rgb = mix(vec3(0.16, 0.3, 0.32), work, 1.0 - smoothstep(0.15, 0.5, bandFine));
    }
  }
  if (stone > 0.5) {
    float course = fract(vDome.y / 0.6);
    float joint = smoothstep(0.0, 0.06, min(course, 1.0 - course));
    float grain = domeHash(floor(vec2(turn * 130.0, vDome.y * 3.0)));
    float near = 1.0 - smoothstep(0.2, 0.6, courseFine);
    diffuseColor.rgb *= mix(1.0, (0.84 + 0.16 * joint) * (0.93 + 0.1 * grain), near);
  }`;

const NIGHT = `#include <emissivemap_fragment>
  float under = 1.0 - smoothstep(8.5, 9.5, vDome.y);
  // The arches, piers and drum lit from their feet; the bazaar's lamps behind the glass.
  vec3 evening = stone * under * vec3(1.0, 0.58, 0.26) * (0.05 + 0.5 * exp(-max(vDome.y, 0.0) / 3.5));
  evening += glass * vec3(0.42, 0.24, 0.09) * (1.0 - 0.85 * frame) * (0.45 + 0.55 * domeHash(floor(frames)));
  // The cap washed from its foot, its ribs drawn in warm light.
  float up = clamp((vDome.y - 9.0) / 21.0, 0.0, 1.0);
  evening += (1.0 - under) * (tile * diffuseColor.rgb * (0.5 - 0.4 * up) + stone * vec3(1.0, 0.7, 0.36) * 0.35);
  // The name over the doors, and the doors' little windows.
  evening += tile * under * vec3(0.4, 2.4, 2.6) + pane * vec3(0.9, 0.6, 0.27);
  totalEmissiveRadiance += evening * domeDark;`;

/** Gives the dome's levels their tiles and their night. `centre` is where it stands; `dark` is the day's. */
export function tiled(model: THREE.Object3D, centre: THREE.Vector3, dark: { value: number }) {
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.Material;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.domeAt = { value: centre };
      shader.uniforms.domeDark = dark;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvDome = (modelMatrix * vec4(transformed, 1.0)).xyz - domeAt;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
        .replace('#include <color_fragment>', PATTERN)
        .replace('#include <emissivemap_fragment>', NIGHT);
    };
    material.needsUpdate = true;
  });
}

/**
 * A smooth `name` over each door, on a plate just in front of the maker's blocky letters. `doors`, `radius` and `name`
 * are the model's spec (degrees round the dome, metres the ground rises there, the words). The plates go onto the
 * levels that have the doors, and shine at night.
 */
export function doorSigns(
  levels: THREE.Object3D[],
  doors: [number, number][],
  radius: number,
  name: string,
  dark: { value: number },
  canvas: HTMLCanvasElement,
) {
  canvas.width = 1024;
  canvas.height = 160;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#0f4c5c';
  pen.fillRect(0, 0, 1024, 160);
  pen.strokeStyle = '#d8b13c';
  pen.lineWidth = 8;
  pen.strokeRect(12, 12, 1000, 136);
  pen.fillStyle = '#f6edd2';
  pen.font = '600 100px system-ui, "Segoe UI", Roboto, sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(name, 512, 86);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    emissiveMap: texture,
    emissive: 0xffffff,
    emissiveIntensity: 0.9,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.domeDark = dark;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float domeDark;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= domeDark;',
      );
  };
  const plates = mergeGeometries(
    doors.map(([degrees, ground]) => {
      const a = THREE.MathUtils.degToRad(degrees);
      const far = radius - 0.55;
      return new THREE.PlaneGeometry(5.1, 0.8)
        .rotateY(a)
        .translate(Math.sin(a) * far, ground + 4.85, Math.cos(a) * far);
    }),
  );
  for (const level of levels.slice(0, 2)) level.add(new THREE.Mesh(plates, material));
}

const CENTRE = { x: -3733, z: -1720 };
/**
 * What stands on the square: the model, the degrees round the dome (0 is south, the way the doors face too) and the
 * metres from its middle. Between the trees and lamps the city already has there, and clear of the doors and steps.
 */
const LAYOUT: [string, number[], number][] = [
  ['prop-parklamp', [-170, -145, -60, -40, 33, 65, 136, 166], 50],
  ['prop-bench', [-150, -91, -68, -45, -15, 13, 30, 70, 90, 138, 160], 47.5],
  ['prop-cafe', [-49, -35, 131], 57],
  ['prop-cafe-2', [-42, 138], 58.5],
  ['prop-cafe-3', [14, 27], 57.5],
  ['prop-bazaar-row', [68, -112], 58],
  ['prop-bazaar-row-2', [89, -90], 58],
  ['prop-melon', [-68, 35], 58],
  ['prop-tandir', [-145], 58],
];

export const SQUARE = LAYOUT.flatMap(([code, degrees, far]) =>
  degrees.map((d) => {
    const a = THREE.MathUtils.degToRad(d);
    return { code, x: CENTRE.x + Math.sin(a) * far, z: CENTRE.z + Math.cos(a) * far, yaw: a };
  }),
);
