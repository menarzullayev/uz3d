// What every material of three.js knows about the hour and the weather: values shared by all of them, set once a frame.
import * as THREE from 'three';

/** A value whose copies are the thing itself: three.js copies the uniforms of a shader for each material. */
export function shared<T extends object>(thing: T) {
  return Object.assign(thing, { clone: () => thing });
}

const air = shared(new THREE.Vector4());
/** Night, wetness of the ground, snow on it (all 0 to 1) and seconds; how hard it rains, and the wind. */
export const airUniforms = { air: { value: air }, falling: { value: shared(new THREE.Vector4()) } };

export const LIT = ['physical', 'lambert', 'phong', 'toon'] as const;
export type Three = Pick<typeof THREE, 'ShaderChunk' | 'ShaderLib'>;

const HEAD = `uniform vec4 air, falling;
float airMirror = 0.0; // how much of a mirror the ground is here
#ifndef SNOW_PART
  #define SNOW_PART 1.0
#endif
float airDice(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float airNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(airDice(i), airDice(i + vec2(1.0, 0.0)), f.x), mix(airDice(i + vec2(0.0, 1.0)), airDice(i + 1.0), f.x), f.y);
}
// Rings of drops on standing water: the slope of one cell's ring, for three drops that take turns.
vec2 airRings(vec2 p, float time) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = p * (1.7 + float(i)) + float(i) * 7.3, cell = floor(q);
    float when = time * 1.4 + airDice(cell + float(i)) * 9.0, turn = fract(when);
    vec2 at = q - cell - 0.25 - 0.5 * vec2(airDice(cell + floor(when)), airDice(cell.yx + floor(when) + 3.1));
    float far = length(at), ring = far - turn * 0.45;
    sum += at / max(far, 0.01) * sin(ring * 70.0) * exp(-ring * ring * 900.0) * (1.0 - turn);
  }
  return sum;
}
`;
/**
 * Before the light falls: rain makes what is rough darker and smooth, water stands where the ground lies low, and snow
 * covers what faces up. \`SHELTERED\` stays as it is, \`PUDDLES\` is ground that may hold water, \`SNOW_PART\` is how
 * much of the snow stays on it.
 */
const weather = (gloss: boolean) => `
#ifndef SHELTERED
if (air.y + air.z > 0.004) {
  float airUp = (vec4(normal, 0.0) * viewMatrix).y;
  vec3 airAt = (vec4(-vViewPosition, 1.0) * viewMatrix).xyz + cameraPosition;
  float airFlat = smoothstep(0.6, 0.97, airUp);
  if (air.y > 0.004) {
    float soak = air.y * (0.45 + 0.55 * airFlat);
    ${
      gloss
        ? `float drinks = smoothstep(0.25, 0.8, roughnessFactor) * (1.0 - metalnessFactor);
    diffuseColor.rgb *= 1.0 - 0.45 * soak * drinks;
    roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.34), soak);
    #ifdef PUDDLES
      float airFar = -dot(vViewPosition, vec3(0.0, 0.0, -1.0));
      float low = airNoise(airAt.xz * 0.21) * 0.6 + airNoise(airAt.xz * 0.9 + 5.0) * 0.4;
      float pool = smoothstep(0.78 - 0.34 * air.y, 0.84 - 0.34 * air.y, low) * smoothstep(0.985, 0.998, airUp);
      diffuseColor.rgb *= 1.0 - 0.45 * pool;
      roughnessFactor = mix(roughnessFactor, 0.05, pool);
      airMirror = max(pool, 0.35 * soak);
      vec3 airWater = vec3(0.0, 1.0, 0.0);
      if (falling.x > 0.01 && airFar < 26.0)
        airWater.xz += airRings(airAt.xz, air.w) * 0.22 * falling.x * (1.0 - smoothstep(10.0, 26.0, airFar));
      normal = normalize(mix(normal, normalize((viewMatrix * vec4(airWater, 0.0)).xyz), pool));
    #endif`
        : 'diffuseColor.rgb *= 1.0 - 0.35 * soak;'
    }
  }
  if (air.z > 0.004) {
    float patchy = airNoise(airAt.xz * 0.55) * 0.55 + airNoise(airAt.xz * 2.7 + 3.0) * 0.45;
    float lies = air.z * SNOW_PART;
    float cover = smoothstep(1.02 - lies * 1.15, 1.25 - lies * 1.05, patchy + 0.35 * lies) * smoothstep(0.45, 0.8, airUp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88) * (0.93 + 0.07 * patchy), cover);
    ${gloss ? 'roughnessFactor = mix(roughnessFactor, 0.85, cover);\n    metalnessFactor *= 1.0 - cover;' : ''}
  }
}
#endif
`;

/** Changes three's own shaders, before the first material is compiled. */
export function installAir({ ShaderChunk, ShaderLib }: Three) {
  const chunks = ShaderChunk as unknown as Record<string, string>;
  chunks.lights_pars_begin += `\n${HEAD}`;
  // The picture has no other use for its alpha: a lens (picture.ts) finds the wet road by it.
  chunks.opaque_fragment += '\n#if defined(PUDDLES) && defined(STANDARD)\n  gl_FragColor.a = 1.0 - airMirror;\n#endif';
  chunks.lights_physical_fragment = weather(true) + chunks.lights_physical_fragment;
  chunks.lights_lambert_fragment = weather(false) + chunks.lights_lambert_fragment;
  for (const name of LIT) Object.assign(ShaderLib[name].uniforms, airUniforms);
}
