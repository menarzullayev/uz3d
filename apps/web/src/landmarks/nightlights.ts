// The landmarks' own night lights (W1): a wash of colour from below, parts that shine, on some a slow run of colour,
// and lamps round the foot so that the wet street takes their colour. It is written into the materials the models
// already have, so no draw call is added; with the effect off nothing is touched.
import * as THREE from 'three';
import type { Look } from '../engine/fx.ts';
import type { Lamp } from '../engine/lamps.ts';

export interface Plan {
  /** Light from below in this colour, full at the foot and gone `to` metres above it. */
  wash: { colour: string; to: number; power: number };
  /**
   * Parts the maker paints `of` shine; `wave` ones run slowly towards the plan's second colour and back,
   * `windows` ones only in the panes of the rooms where somebody is still up.
   */
  glow: { of: string[]; colour: string; power: number; wave?: boolean; windows?: boolean }[];
  /** The second colour of the run. */
  wave?: string;
  /** A ring of lamps on the ground, `radius` metres round the model. */
  ring: { colour: string; radius: number; count: number };
}

const TOWER_GLASS = ['#5b87a8', '#7f97a8', '#4d7f74', '#3e6f8e', '#6f8fa6', '#2f5b7c'];

// a: warm, as the city lights its monuments; b: the colours of the flag; c: colour that moves.
export const PLANS: Record<string, Record<Look, Plan>> = {
  'lm-tvtower': {
    a: {
      wash: { colour: '#ffb264', to: 190, power: 0.7 },
      glow: [
        { of: ['#3b6f9f'], colour: '#ffd9a0', power: 2.6 },
        { of: ['#c4433a'], colour: '#ff2a18', power: 3 },
        { of: ['#c9ced4'], colour: '#e8f0ff', power: 1.6 },
      ],
      ring: { colour: '#ffb264', radius: 62, count: 18 },
    },
    b: {
      wash: { colour: '#1fa3e0', to: 210, power: 0.8 },
      glow: [
        { of: ['#3b6f9f'], colour: '#f4fbff', power: 2.6 },
        { of: ['#c4433a'], colour: '#1fd060', power: 2.6 },
        { of: ['#c9ced4'], colour: '#f4fbff', power: 2 },
      ],
      ring: { colour: '#1fa3e0', radius: 62, count: 18 },
    },
    c: {
      wash: { colour: '#2f7bff', to: 260, power: 0.45 },
      glow: [
        { of: ['#dcdcd6'], colour: '#1768d8', power: 0.7, wave: true },
        { of: ['#3b6f9f'], colour: '#8ff4ff', power: 2.6, wave: true },
        { of: ['#c4433a', '#c9ced4'], colour: '#3ad8ff', power: 2.2, wave: true },
      ],
      wave: '#ffbe45',
      ring: { colour: '#4f86ff', radius: 62, count: 18 },
    },
  },
  // The dome has its own evening (chorsu.ts); these lift it from the square.
  'lm-chorsu': {
    a: {
      wash: { colour: '#ffac55', to: 22, power: 0.5 },
      glow: [],
      ring: { colour: '#ffb264', radius: 52, count: 20 },
    },
    b: {
      wash: { colour: '#e9f4ff', to: 24, power: 0.4 },
      glow: [{ of: ['#2f9ea6', '#63b9b4'], colour: '#0d8fd0', power: 0.55 }],
      ring: { colour: '#35c46a', radius: 52, count: 20 },
    },
    c: {
      wash: { colour: '#ffac55', to: 18, power: 0.4 },
      glow: [{ of: ['#2f9ea6', '#63b9b4'], colour: '#14c4b4', power: 0.6, wave: true }],
      wave: '#1e6ee8',
      ring: { colour: '#3fd2c4', radius: 52, count: 20 },
    },
  },
  'lm-humo': {
    a: {
      wash: { colour: '#dbe8ff', to: 34, power: 0.28 },
      glow: [
        { of: ['#33597d'], colour: '#ffd092', power: 0.9 },
        { of: ['#2f7fc1'], colour: '#35b4ff', power: 2.8 },
      ],
      ring: { colour: '#cfe0ff', radius: 105, count: 28 },
    },
    b: {
      wash: { colour: '#f2f8ff', to: 34, power: 0.24 },
      glow: [
        { of: ['#33597d'], colour: '#1a9be0', power: 1.3 },
        { of: ['#2f7fc1'], colour: '#1fd060', power: 2.6 },
        { of: ['#b9c2c9'], colour: '#1c6fd0', power: 0.8 },
      ],
      ring: { colour: '#35c46a', radius: 105, count: 28 },
    },
    c: {
      wash: { colour: '#2a7fd8', to: 40, power: 0.5 },
      glow: [
        { of: ['#e8eaec'], colour: '#1d8bff', power: 1.1, wave: true },
        { of: ['#33597d'], colour: '#123a8c', power: 1, wave: true },
        { of: ['#2f7fc1'], colour: '#40e0ff', power: 2.8, wave: true },
      ],
      wave: '#ffbe45',
      ring: { colour: '#2fb8e0', radius: 105, count: 28 },
    },
  },
  // Temur on his horse: the floodlights of the square, his gilded letters alive.
  'lm-temur': {
    a: {
      wash: { colour: '#ffcf96', to: 30, power: 0.3 },
      glow: [
        { of: ['#d9ac45'], colour: '#ffc45a', power: 0.9 },
        // The bronze rider, caught by the floodlights: the wash alone leaves so dark a metal black.
        { of: ['#626b53', '#4a5141'], colour: '#ffb264', power: 0.12 },
      ],
      ring: { colour: '#ffb264', radius: 12, count: 10 },
    },
    b: {
      wash: { colour: '#eaf4ff', to: 30, power: 0.45 },
      glow: [
        { of: ['#d9ac45'], colour: '#ffc45a', power: 0.9 },
        { of: ['#626b53', '#4a5141'], colour: '#eaf4ff', power: 0.08 },
      ],
      ring: { colour: '#dfeeff', radius: 12, count: 10 },
    },
    c: {
      wash: { colour: '#2fbfd0', to: 30, power: 0.45 },
      glow: [
        { of: ['#d9ac45'], colour: '#ffc45a', power: 1, wave: true },
        { of: ['#626b53', '#4a5141'], colour: '#2fbfd0', power: 0.1, wave: true },
      ],
      wave: '#35e0d0',
      ring: { colour: '#7fb8ff', radius: 12, count: 10 },
    },
  },
  // The chimes: brick in the floodlights, a lamp behind the dials and one in the belfry. They stand on both sides of the
  // street, so there is no ring of lamps round their middle.
  'lm-chimes': {
    a: {
      wash: { colour: '#ffb25c', to: 30, power: 0.75 },
      glow: [
        { of: ['#f4f2ea'], colour: '#fff0cc', power: 1.15 },
        { of: ['#e9dcbd'], colour: '#ffcf8a', power: 0.3 },
        { of: ['#3a3029'], colour: '#ffab4d', power: 0.55 },
      ],
      ring: { colour: '#ffb264', radius: 0, count: 0 },
    },
    b: {
      wash: { colour: '#ffd9a8', to: 30, power: 0.6 },
      glow: [
        { of: ['#f4f2ea'], colour: '#f4fbff', power: 1.3 },
        { of: ['#e9dcbd'], colour: '#1fa3e0', power: 0.55 },
        { of: ['#3a3029'], colour: '#35c46a', power: 0.5 },
      ],
      ring: { colour: '#1fa3e0', radius: 0, count: 0 },
    },
    c: {
      wash: { colour: '#ffac55', to: 26, power: 0.6 },
      glow: [
        { of: ['#f4f2ea'], colour: '#fff0cc', power: 1.15 },
        { of: ['#e9dcbd', '#3a3029'], colour: '#ffb040', power: 0.55, wave: true },
      ],
      wave: '#2fbfd0',
      ring: { colour: '#ffb264', radius: 0, count: 0 },
    },
  },
  // The palace of forums: its white columns lifted from below, the halls lit behind their tall glass.
  'lm-forums': {
    a: {
      wash: { colour: '#ffd6a0', to: 44, power: 0.5 },
      glow: [
        { of: ['#2c3d4e'], colour: '#ffcf8a', power: 0.7 },
        { of: ['#e4e8ea'], colour: '#fff0d4', power: 0.4 },
        { of: ['#d2a842'], colour: '#ffc45a', power: 0.9 },
      ],
      ring: { colour: '#ffc98a', radius: 80, count: 26 },
    },
    b: {
      wash: { colour: '#eaf4ff', to: 44, power: 0.42 },
      glow: [
        { of: ['#2c3d4e'], colour: '#ffe2b8', power: 0.65 },
        { of: ['#e4e8ea'], colour: '#1fa3e0', power: 0.7 },
        { of: ['#d2a842'], colour: '#ffc45a', power: 0.9 },
      ],
      ring: { colour: '#35c46a', radius: 80, count: 26 },
    },
    c: {
      wash: { colour: '#ffd6a0', to: 36, power: 0.4 },
      glow: [
        { of: ['#2c3d4e'], colour: '#ffcf8a', power: 0.65 },
        { of: ['#e4e8ea', '#d2a842'], colour: '#35e0d0', power: 0.7, wave: true },
      ],
      wave: '#2f66ff',
      ring: { colour: '#3fd2c4', radius: 80, count: 26 },
    },
  },
  'lm-nbu': {
    a: {
      wash: { colour: '#ffac55', to: 60, power: 0.4 },
      glow: [
        { of: ['#dfe2e2'], colour: '#ffd9a0', power: 0.55 },
        { of: ['#cfd6da'], colour: '#ffd092', power: 0.6 },
        { of: ['#45708a'], colour: '#ffd08a', power: 1.1, windows: true },
      ],
      ring: { colour: '#ffb264', radius: 44, count: 16 },
    },
    b: {
      wash: { colour: '#1fa3e0', to: 80, power: 0.4 },
      glow: [
        { of: ['#dfe2e2'], colour: '#f4fbff', power: 0.8 },
        { of: ['#cfd6da'], colour: '#1a9be0', power: 1.2 },
        { of: ['#45708a'], colour: '#e8f4ff', power: 0.9, windows: true },
      ],
      ring: { colour: '#35c46a', radius: 44, count: 16 },
    },
    c: {
      wash: { colour: '#2f7bff', to: 100, power: 0.3 },
      glow: [
        { of: ['#dfe2e2', '#cfd6da'], colour: '#35e0d0', power: 0.9, wave: true },
        { of: ['#45708a'], colour: '#ffd9a0', power: 0.9, windows: true },
      ],
      wave: '#2f66ff',
      ring: { colour: '#3fd2c4', radius: 44, count: 16 },
    },
  },
  // Six towers spread over half a kilometre: their floor lines and their windows, no ring of lamps.
  'lm-hilton': {
    a: {
      wash: { colour: '#ffac55', to: 30, power: 0.45 },
      glow: [
        { of: ['#cfd6da'], colour: '#ffd9a0', power: 0.6 },
        { of: TOWER_GLASS, colour: '#ffd08a', power: 1.1, windows: true },
      ],
      ring: { colour: '#ffb264', radius: 0, count: 0 },
    },
    b: {
      wash: { colour: '#1fa3e0', to: 40, power: 0.4 },
      glow: [
        { of: ['#cfd6da'], colour: '#1a9be0', power: 1.1 },
        { of: TOWER_GLASS, colour: '#e8f4ff', power: 0.9, windows: true },
      ],
      ring: { colour: '#1fa3e0', radius: 0, count: 0 },
    },
    c: {
      wash: { colour: '#2f7bff', to: 40, power: 0.35 },
      glow: [
        { of: ['#cfd6da'], colour: '#35e0d0', power: 0.9, wave: true },
        { of: TOWER_GLASS, colour: '#ffd9a0', power: 0.9, windows: true },
      ],
      wave: '#2f66ff',
      ring: { colour: '#3fd2c4', radius: 0, count: 0 },
    },
  },
  'lm-nest': {
    a: {
      wash: { colour: '#ffac55', to: 60, power: 0.45 },
      glow: [
        { of: ['#e6e8ea'], colour: '#ffe2b0', power: 0.9 },
        { of: ['#cfd6da'], colour: '#ffd092', power: 0.5 },
        { of: ['#4f7f9c'], colour: '#ffd08a', power: 1.1, windows: true },
      ],
      ring: { colour: '#ffb264', radius: 55, count: 20 },
    },
    b: {
      wash: { colour: '#1fa3e0', to: 90, power: 0.4 },
      glow: [
        { of: ['#e6e8ea'], colour: '#f4fbff', power: 1.2 },
        { of: ['#cfd6da'], colour: '#1a9be0', power: 1 },
        { of: ['#4f7f9c'], colour: '#e8f4ff', power: 0.9, windows: true },
      ],
      ring: { colour: '#35c46a', radius: 55, count: 20 },
    },
    c: {
      wash: { colour: '#2f7bff', to: 120, power: 0.3 },
      glow: [
        { of: ['#e6e8ea', '#cfd6da'], colour: '#35e0d0', power: 0.9, wave: true },
        { of: ['#4f7f9c'], colour: '#ffd9a0', power: 0.9, windows: true },
      ],
      wave: '#2f66ff',
      ring: { colour: '#3fd2c4', radius: 55, count: 20 },
    },
  },
  // The theatre: warm stone, gilded door frames and the fountain before it.
  'lm-navoi': {
    a: {
      wash: { colour: '#ffb264', to: 24, power: 0.55 },
      glow: [
        // Light from the halls behind the arched windows and the open doors.
        { of: ['#42352c'], colour: '#ffd9a0', power: 0.65 },
        { of: ['#c9a04a'], colour: '#ffc45a', power: 0.9 },
        { of: ['#dcecf2'], colour: '#ffe2b0', power: 0.9 },
        { of: ['#4f93b8'], colour: '#2fbfd0', power: 0.3 },
      ],
      ring: { colour: '#ffb264', radius: 70, count: 24 },
    },
    b: {
      wash: { colour: '#eaf4ff', to: 24, power: 0.4 },
      glow: [
        { of: ['#42352c'], colour: '#ffe2b8', power: 0.65 },
        { of: ['#c9a04a'], colour: '#ffc45a', power: 0.9 },
        { of: ['#dcecf2'], colour: '#f4fbff', power: 1.2 },
        { of: ['#4f93b8'], colour: '#1fa3e0', power: 0.5 },
      ],
      ring: { colour: '#35c46a', radius: 70, count: 24 },
    },
    c: {
      wash: { colour: '#ffac55', to: 20, power: 0.45 },
      glow: [
        { of: ['#42352c'], colour: '#ffd9a0', power: 0.65 },
        { of: ['#dcecf2', '#4f93b8'], colour: '#35e0d0', power: 0.7, wave: true },
      ],
      wave: '#2f66ff',
      ring: { colour: '#3fd2c4', radius: 70, count: 24 },
    },
  },
};

/** Shared by every lit landmark: how strongly the night lights burn and the seconds of their movement. */
export const nightUniforms = { nightOn: { value: 0 }, nightTime: { value: 0 } };

// Heights are taken from the model's own origin, not the mesh's: the packed mesh sits at the middle of the model.
const VERTEX_HEAD = `attribute vec4 night; uniform float nightFoot; uniform vec3 nightOrigin;
varying vec4 vNight; varying vec3 vNightAt; varying vec2 vNightWall;`;
const VERTEX = `vNight = night;
vNightAt = (modelMatrix * vec4(transformed, 1.0)).xyz - nightOrigin;
vNightAt.y -= nightFoot;
// Metres along the wall, shifted from wall to wall, and how flat the face lies.
vec3 nightN = normalize(mat3(modelMatrix) * normal);
vNightWall = vec2((vNightAt.z * nightN.x - vNightAt.x * nightN.z) / max(length(nightN.xz), 0.001)
  + atan(nightN.x, nightN.z + 0.0001) * 37.0, abs(nightN.y));`;
const FRAGMENT_HEAD = `uniform float nightOn, nightTime, nightTo; uniform vec3 nightWash, nightWave;
varying vec4 vNight; varying vec3 vNightAt; varying vec2 vNightWall;`;
// The run of colour climbs and turns round the building, one swell in some eight seconds: nothing flickers.
// Nothing is worked out by day, or with the effect off. Windows are 3 m by 3.6 m panes, a third of them lit;
// far away they turn into their own average, so nothing shimmers.
const FRAGMENT = `if (nightOn > 0.0) {
float nightRun = max(vNight.a, 0.0) * (0.5 + 0.5 * sin(vNightAt.y * 0.06 + atan(vNightAt.x, vNightAt.z) * 2.0 - nightTime * 0.8));
vec3 nightOwn = mix(vNight.rgb, nightWave * max(vNight.r, max(vNight.g, vNight.b)), nightRun);
vec2 nightCell = vec2(vNightWall.x / 3.0, vNightAt.y / 3.6);
vec2 nightFar = fwidth(nightCell);
if (vNight.a < -0.5) {
  float nightDice = fract(sin(dot(floor(nightCell), vec2(12.9898, 78.233))) * 43758.5453);
  vec2 nightPane = step(vec2(0.1, 0.2), fract(nightCell)) * step(fract(nightCell), vec2(0.9, 0.85));
  float nightLitPane = step(nightDice, 0.34) * (0.5 + 1.5 * nightDice) * nightPane.x * nightPane.y;
  nightOwn *= mix(nightLitPane, 0.18, clamp(max(nightFar.x, nightFar.y) * 2.0 - 0.6, 0.0, 1.0)) * step(vNightWall.y, 0.5);
}
totalEmissiveRadiance += nightOn * (nightOwn + diffuseColor.rgb * nightWash * (1.0 - smoothstep(0.0, nightTo, vNightAt.y)));
}`;

/** Writes the plan into every mesh and material of the model (all its levels). `foot` is its ground above its origin. */
export function nightLit(model: THREE.Object3D, plan: Plan, foot = 0) {
  const painted = plan.glow.flatMap((g) =>
    g.of.map((of) => ({
      of: new THREE.Color(of),
      light: new THREE.Color(g.colour).multiplyScalar(g.power),
      kind: g.windows ? -1 : g.wave ? 1 : 0,
    })),
  );
  const uniforms = {
    ...nightUniforms,
    nightFoot: { value: foot },
    nightOrigin: { value: model.position },
    nightTo: { value: plan.wash.to },
    nightWash: { value: new THREE.Color(plan.wash.colour).multiplyScalar(plan.wash.power) },
    nightWave: { value: new THREE.Color(plan.wave ?? '#000000') },
  };
  const done = new Set<THREE.Material>();
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const colour = mesh.geometry.getAttribute('color');
    const count = mesh.geometry.getAttribute('position').count;
    const night = new Float32Array(count * 4);
    for (let i = 0; colour && i < count; i++) {
      // Half a step of a byte on either side: the colours may have been stored as bytes.
      const own = painted.find(
        (p) =>
          Math.abs(p.of.r - colour.getX(i)) < 0.003 &&
          Math.abs(p.of.g - colour.getY(i)) < 0.003 &&
          Math.abs(p.of.b - colour.getZ(i)) < 0.003,
      );
      if (own) night.set([own.light.r, own.light.g, own.light.b, own.kind], i * 4);
    }
    mesh.geometry.setAttribute('night', new THREE.BufferAttribute(night, 4));
    const material = mesh.material as THREE.Material;
    if (done.has(material)) return;
    done.add(material);
    // Chorsu's tiles and the shop windows have written their own shader there: it runs first.
    const before = material.onBeforeCompile;
    const key = `night ${material.customProgramCacheKey()}`;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
        .replace('#include <lights_fragment_begin>', `${FRAGMENT}\n#include <lights_fragment_begin>`);
    };
    material.customProgramCacheKey = () => key;
    material.needsUpdate = true;
  });
}

/** The lamps round the foot of a landmark that stands at `at`, its ground at `ground`. */
export function footLamps({ ring: r }: Plan, at: { x: number; z: number }, ground: number): Lamp[] {
  const { r: red, g, b } = new THREE.Color(r.colour);
  return Array.from({ length: r.count }, (_, i) => {
    const a = (i / r.count) * Math.PI * 2;
    return {
      x: at.x + Math.sin(a) * r.radius,
      y: ground + 3,
      z: at.z + Math.cos(a) * r.radius,
      height: 3,
      colour: [red, g, b] as const,
      power: 0.9,
      reach: 24,
    };
  });
}
