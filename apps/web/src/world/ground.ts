// The ground between the roads: patches of soil, dry grass and gravel, and the grain of art's ground atlas, over the
// one colour pipeline/city paints each kind of ground with; paved squares and paths are laid in slabs, and kerbs and
// ditches are built of stone, drawn here. A weak phone gets the patches and the slabs without the pictures.
import type { AssetEntry } from '@uz3d/core';
import * as THREE from 'three';
import registry from '../../../../assets/registry/mat-atlas-ground.json' with { type: 'json' };
import type { Quality } from '../engine/stage.ts';
import { createLibrary } from '../landmarks/library.ts';

/** A colour of pipeline/city as its vertices carry it: linear, in bytes. */
export const linear = (hex: string) =>
  [0, 2, 4].map((i) => Math.round(255 * (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) / 255);
/** As pipeline/city paints them (mesh.ts, drape.ts and street.ts); water, parking and asphalt stay as they are. */
const KINDS = {
  EARTH: '8f8a74',
  GRASS: '6f8a4a',
  WOOD: '4f6b38',
  PAVED: 'b0ab9e',
  PATH: 'a59c8f',
  KERB: 'aba9a1',
  DITCH: '35473c',
};
/** The cells of the atlas, in the order the shader asks for them. */
const CELLS = ['mat-ground-2', 'mat-ground-3', 'mat-ground-4'];

const HEAD = `varying float vAlong;
uniform sampler2D soilMap; uniform float soilReady; uniform vec4 soilCells[3]; uniform vec3 soilGrid;
uniform sampler2D soilDice;
${Object.entries(KINDS)
  .map(([name, hex]) => `const vec3 ${name} = vec3(${linear(hex).map((v) => v.toFixed(5))});`)
  .join('\n')}
// Smooth random values, one in every \`size\` metres: read from a picture of dice, cheaper on a phone than computed.
vec4 dice(float size, vec2 shift, vec2 dx, vec2 dy) {
  vec2 p = vPlace / size + shift, f = fract(p);
  return textureGrad(soilDice, (floor(p) + f * f * (3.0 - 2.0 * f) + 0.5) / 64.0, dx / (size * 64.0), dy / (size * 64.0));
}
bool paintedAs(vec3 kind) { return all(lessThan(abs(vColor.rgb - kind), vec3(0.003))); }
// The picture of a cell over its own average: what it adds to a colour without changing it on the whole.
vec3 weave(vec4 cell, vec2 dx, vec2 dy) {
  if (soilReady < 0.5) return vec3(1.0);
  vec2 box = 1.0 / soilGrid.xy;
  vec2 one = (1.0 - 2.0 * soilGrid.z) * box / cell.z;
  vec2 uv = (cell.xy + soilGrid.z + fract(vPlace / cell.z) * (1.0 - 2.0 * soilGrid.z)) * box;
  vec3 mean = textureLod(soilMap, (cell.xy + 0.5) * box, log2(float(textureSize(soilMap, 0).x) * box.x)).rgb;
  // Far off the repeat would show as rows: the patches alone go on there.
  float near = 1.0 - smoothstep(0.04, 0.25, max(length(dx), length(dy))); // metres a pixel
  return mix(vec3(1.0), clamp(textureGrad(soilMap, uv, dx * one, dy * one).rgb / max(mean, vec3(0.02)), 0.4, 1.8), near);
}
// Slabs of half a metre with straight joints, each a shade of its own; gone before they would shimmer.
float slabs(vec2 dx, vec2 dy) {
  vec2 p = vPlace * 2.0, edge = abs(fract(p) - 0.5);
  float pixel = max(length(dx), length(dy)); // metres a pixel
  float joint = smoothstep(0.48 - pixel, 0.48 + pixel, max(edge.x, edge.y));
  float shade = textureGrad(soilDice, (floor(p) + 0.5) / 64.0, dx / 32.0, dy / 32.0).a - 0.5;
  return 1.0 + (1.0 - smoothstep(0.02, 0.12, pixel)) * (0.1 * shade - 0.16 * joint);
}`;

// Roads have uv: they are left to the road material.
const BODY = `if (vUv.x + vUv.y < 1e-4) {
  vec2 dx = dFdx(vPlace), dy = dFdy(vPlace);
  vec4 fine = dice(8.0, vec2(0.0), dx, dy), broad = dice(29.0, vec2(17.0, 31.0), dx, dy);
  float patches = fine.r, wide = broad.r;
  // Without the pictures, a grain of half a metre near by, gone before it would shimmer.
  float grain = (dice(0.45, vec2(7.0), dx, dy).b - 0.5) * (1.0 - smoothstep(0.1, 0.4, max(length(dx), length(dy)))) * (1.0 - soilReady);
  if (paintedAs(EARTH)) {
    float gravel = smoothstep(0.6, 0.7, fine.g);
    float weeds = smoothstep(0.5, 0.72, broad.g);
    diffuseColor.rgb *= 0.8 + 0.26 * patches + 0.18 * wide + 0.3 * grain;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.18, 1.1, 0.94), gravel * (1.0 - weeds));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 1.06, 0.55), weeds * 0.85);
    diffuseColor.rgb *= mix(weave(soilCells[1], dx, dy), weave(soilCells[2], dx, dy), gravel);
  } else if (paintedAs(GRASS) || paintedAs(WOOD)) {
    // One lawn everywhere: the map's lawns and woods alike, a dusty green.
    diffuseColor.rgb *= GRASS / vColor.rgb * vec3(0.8, 0.74, 0.72);
    diffuseColor.rgb *= mix(vec3(0.82, 0.88, 0.8), vec3(1.22, 1.12, 0.9), patches * 0.6 + wide * 0.4) * (1.0 + 0.3 * grain);
    diffuseColor.rgb *= weave(soilCells[0], dx, dy);
#ifdef STANDARD
    // Tufts, two sizes of them, each gone before it would shimmer.
    float pixel = max(length(dx), length(dy));
    float tuft = dice(1.3, vec2(3.0), dx, dy).g - 0.5, blade = dice(0.24, vec2(11.0), dx, dy).b - 0.5;
    diffuseColor.rgb *= 1.0 + 0.34 * tuft * (1.0 - smoothstep(0.15, 0.8, pixel)) + 0.4 * blade * (1.0 - smoothstep(0.03, 0.12, pixel));
    // Worn through to the soil in places.
    float bare = smoothstep(0.62, 0.76, broad.a * 0.5 + fine.a * 0.5);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * EARTH / GRASS, 0.85 * bare);
#endif
  } else if (paintedAs(PAVED) || paintedAs(PATH)) {
    diffuseColor.rgb *= (0.94 + 0.07 * patches + 0.05 * wide) * slabs(dx, dy);
#ifdef STANDARD
    // Squares are framed in reddish stone every four metres; both are stained here and there.
    float pixel = max(length(dx), length(dy));
    if (paintedAs(PAVED)) {
      vec2 band = 1.0 - smoothstep(vec2(0.25), vec2(0.25 + pixel), abs(mod(vPlace, 4.0) - 0.25));
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.88, 0.72, 0.65), max(band.x, band.y) * (1.0 - smoothstep(0.1, 0.5, pixel)));
    }
    diffuseColor.rgb *= 1.0 - 0.2 * smoothstep(0.6, 0.85, fine.g);
  } else if (paintedAs(KERB)) {
    // Kerb stones a metre long, a shade each; the narrow top has no joints (vAlong stands still there).
    float pixel = max(length(dx), length(dy));
    float stone = textureGrad(soilDice, (vec2(floor(vAlong), 0.0) + 0.5) / 64.0, vec2(0.0), vec2(0.0)).a;
    float joint = (1.0 - smoothstep(0.015, 0.015 + pixel, abs(vAlong - floor(vAlong + 0.5)))) * (1.0 - smoothstep(0.03, 0.15, pixel));
    // Far off the stones are one grey, or their shades would flicker.
    stone = mix(stone, 0.5, smoothstep(0.1, 0.5, pixel));
    diffuseColor.rgb *= (0.8 + 0.3 * stone + 0.14 * (fine.b - 0.5)) * (1.0 - 0.55 * joint);
  } else if (paintedAs(DITCH)) {
    // The ariq: silt and water, and concrete lips where the city gives a way across it (uv.x from -1 to -2).
    float across = -vUv.x - 1.0, soft = fwidth(vUv.x);
    float wet = smoothstep(0.35, 0.62, broad.r * 0.4 + fine.b * 0.6);
    vec3 bed = mix(vec3(0.15, 0.13, 0.1) * (0.6 + 0.8 * dice(0.4, vec2(3.0), dx, dy).a), vec3(0.028, 0.05, 0.045), wet);
    if (across > -0.5) {
      float inside = 1.0 - smoothstep(0.32 - soft, 0.32 + soft, abs(across - 0.5));
      // The near wall of the trough lies in shade.
      bed = mix(vec3(0.36, 0.34, 0.3) * (0.85 + 0.3 * fine.a), bed * (0.45 + 0.55 * smoothstep(0.18, 0.5, across)), inside);
    }
    diffuseColor.rgb = bed;
#endif
  }
}`;

/** The same dice on every machine, so that everyone sees the same ground. */
function diceTexture() {
  let seed = 1;
  const data = new Uint8Array(64 * 64 * 4).map(() => (seed = (seed * 48271) % 2147483647) % 256);
  const texture = new THREE.DataTexture(data, 64, 64);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Adds the ground to the ground material (after `groundMaterial`, whose uv and `vPlace` it reads). */
export function groundDetail(material: THREE.Material) {
  const uniforms = {
    soilDice: { value: diceTexture() },
    soilMap: { value: null as THREE.Texture | null },
    soilReady: { value: 0 },
    soilCells: { value: CELLS.map(() => new THREE.Vector4()) },
    soilGrid: { value: new THREE.Vector3(1, 1, 0) },
  };
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    // Metres along a wall-like face (a kerb's side), from the way it looks; stands still on flat ground.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vAlong = abs(normal.y) < 0.5 && length(normal.xz) > 0.5
          ? dot((modelMatrix * vec4(position, 1.0)).xz, normalize(vec2(-normal.z, normal.x))) : 0.5;`,
      );
    // Before main: `vColor` is declared by then.
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', () => `${HEAD}\nvoid main() {`)
      .replace('#include <color_fragment>', () => `#include <color_fragment>\n${BODY}`);
  };
  return uniforms;
}

/** Gives the ground its pictures, once they are in; a weak phone goes without. */
export async function groundPictures(
  uniforms: ReturnType<typeof groundDetail>,
  renderer: THREE.WebGLRenderer,
  tier: Quality['tier'],
  assets: string,
) {
  if (tier === 'low') return;
  const [model] = await createLibrary(renderer, assets).load(registry as unknown as AssetEntry, tier);
  let material: THREE.MeshStandardMaterial | undefined;
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) material ??= o.material as THREE.MeshStandardMaterial;
  });
  const { cells, columns, rows, inset, metres } = (material?.userData ?? {}) as {
    cells: string[];
    columns: number;
    rows: number;
    inset: number;
    metres: number[];
  };
  if (!material?.map || !cells) throw new Error('mat-atlas-ground has no picture');
  CELLS.forEach((code, i) => {
    const at = cells.indexOf(code);
    if (at < 0) throw new Error(`mat-atlas-ground has no ${code}`);
    uniforms.soilCells.value[i].set(at % columns, Math.floor(at / columns), metres[at], 0);
  });
  uniforms.soilGrid.value.set(columns, rows, inset);
  uniforms.soilMap.value = material.map;
  uniforms.soilReady.value = 1;
}
