// The wind in a flag: the cloth of prop-flagpole hangs from its pole and runs in waves to its free end. The model is cut
// into strips for it; positions are stored quantised, so the wave is worked out in metres and put back.
import type * as THREE from 'three';
import { wind } from './wind.ts';

/** Metres of the pole's height above which there is cloth, and from which distance beside the pole on. */
const [UNDER, BESIDE] = [7.4, 0.07];

const HEAD = `uniform mat4 flagLocal, flagBack; uniform float flagTime;
float flagWave(vec2 p, float t) {
  return pow(min(1.0, max(p.x, 0.0) / 1.6), 1.3) * (0.2 * sin(p.x * 2.5 - t * 4.2 + p.y * 0.7) + 0.07 * sin(p.x * 5.3 - t * 6.7 - p.y * 1.6));
}
bool flagCloth(vec3 at) { return at.y > ${UNDER} && at.y < 9.0 && at.x > ${BESIDE}; }
float flagOwn(mat4 stands) { return flagTime + dot(stands[3].xyz, vec3(0.37, 0.0, 0.53)); }`;
const BEND = `#include <begin_vertex>
  vec3 flagAt = (flagLocal * vec4(transformed, 1.0)).xyz;
  if (flagCloth(flagAt)) {
    #ifdef USE_INSTANCING
      float flagT = flagOwn(instanceMatrix);
    #else
      float flagT = flagTime;
    #endif
    flagAt.z += flagWave(flagAt.xy, flagT);
    flagAt.y -= 0.035 * flagAt.x * flagAt.x; // its own weight
    transformed = (flagBack * vec4(flagAt, 1.0)).xyz;
  }`;
/**
 * The folds catch the light. Worked out beside the pole as it was loaded and put back into the stored positions' own axes;
 * how the pole is turned on its street comes after, from three (`instanceMatrix`, `normalMatrix`).
 */
const LIGHT = `#include <beginnormal_vertex>
  vec3 flagHere = (flagLocal * vec4(position, 1.0)).xyz;
  vec3 flagFace = mat3(flagLocal) * objectNormal;
  // Only the two sides of the cloth: the rope beside it has faces that look up.
  if (flagCloth(flagHere) && abs(flagFace.z) > 0.5 * length(flagFace)) {
    #ifdef USE_INSTANCING
      float flagN = flagOwn(instanceMatrix);
    #else
      float flagN = flagTime;
    #endif
    float slope = (flagWave(flagHere.xy + vec2(0.05, 0.0), flagN) - flagWave(flagHere.xy - vec2(0.05, 0.0), flagN)) * 10.0;
    objectNormal = normalize(vec3(-slope, 0.0, 1.0) * mat3(flagLocal)) * (flagFace.z < 0.0 ? -1.0 : 1.0);
  }`;

/** Written into a level of the flagpole, whose mesh stands where it was loaded. */
export function wave(mesh: THREE.Mesh) {
  mesh.updateWorldMatrix(true, false);
  const uniforms = {
    flagTime: wind.time,
    flagLocal: { value: mesh.matrixWorld.clone() },
    flagBack: { value: mesh.matrixWorld.clone().invert() },
  };
  const material = (mesh.material as THREE.Material).clone();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `${HEAD}\n${shader.vertexShader
      .replace('#include <beginnormal_vertex>', LIGHT)
      .replace('#include <begin_vertex>', BEND)}`;
  };
  material.customProgramCacheKey = () => 'flag';
  mesh.material = material;
}
