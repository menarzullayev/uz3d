// The landmarks' own night lights (W1): a wash of colour from below, parts that shine, on some a slow run of colour,
// and lamps round the foot so that the wet street takes their colour. It is written into the materials the models
// already have, so no draw call is added; with the effect off nothing is touched.
import * as THREE from 'three';
import type { Look } from '../engine/fx.ts';
import type { Lamp } from '../engine/lamps.ts';

export interface Plan {
  /** Light from below in this colour, full at the foot and gone `to` metres above it. */
  wash: { colour: string; to: number; power: number };
  /** Parts the maker paints `of` shine; `wave` ones run slowly towards the plan's second colour and back. */
  glow: { of: string[]; colour: string; power: number; wave?: boolean }[];
  /** The second colour of the run. */
  wave?: string;
  /** A ring of lamps on the ground, `radius` metres round the model. */
  ring: { colour: string; radius: number; count: number };
}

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
      wave: '#c04bff',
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
      wave: '#3b4dff',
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
      wash: { colour: '#7d5cff', to: 40, power: 0.5 },
      glow: [
        { of: ['#e8eaec'], colour: '#1d8bff', power: 1.1, wave: true },
        { of: ['#33597d'], colour: '#123a8c', power: 1, wave: true },
        { of: ['#2f7fc1'], colour: '#40e0ff', power: 2.8, wave: true },
      ],
      wave: '#ff3fa4',
      ring: { colour: '#8a63ff', radius: 105, count: 28 },
    },
  },
};

/** Shared by every lit landmark: how strongly the night lights burn and the seconds of their movement. */
export const nightUniforms = { nightOn: { value: 0 }, nightTime: { value: 0 } };

const VERTEX_HEAD = 'attribute vec4 night; uniform float nightFoot; varying vec4 vNight; varying vec3 vNightAt;';
const VERTEX = `vNight = night;
vNightAt = (modelMatrix * vec4(transformed, 1.0)).xyz - modelMatrix[3].xyz;
vNightAt.y -= nightFoot;`;
const FRAGMENT_HEAD = `uniform float nightOn, nightTime, nightTo; uniform vec3 nightWash, nightWave;
varying vec4 vNight; varying vec3 vNightAt;`;
// The run of colour climbs and turns round the building, one swell in some eight seconds: nothing flickers.
// Nothing is worked out by day, or with the effect off.
const FRAGMENT = `if (nightOn > 0.0) {
float nightRun = vNight.a * (0.5 + 0.5 * sin(vNightAt.y * 0.06 + atan(vNightAt.x, vNightAt.z) * 2.0 - nightTime * 0.8));
vec3 nightOwn = mix(vNight.rgb, nightWave * max(vNight.r, max(vNight.g, vNight.b)), nightRun);
totalEmissiveRadiance += nightOn * (nightOwn + diffuseColor.rgb * nightWash * (1.0 - smoothstep(0.0, nightTo, vNightAt.y)));
}`;

/** Writes the plan into every mesh and material of the model (all its levels). `foot` is its ground above its origin. */
export function nightLit(model: THREE.Object3D, plan: Plan, foot = 0) {
  const painted = plan.glow.flatMap((g) =>
    g.of.map((of) => ({
      of: new THREE.Color(of),
      light: new THREE.Color(g.colour).multiplyScalar(g.power),
      wave: g.wave ? 1 : 0,
    })),
  );
  const uniforms = {
    ...nightUniforms,
    nightFoot: { value: foot },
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
      if (own) night.set([own.light.r, own.light.g, own.light.b, own.wave], i * 4);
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
