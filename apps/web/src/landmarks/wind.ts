// Plant shading: wind in the vertex shader (the top leans, leaves tremble, the foot stays) and leaves lit from both sides.
import { Color, type Group, type Material, type Mesh, MeshDepthMaterial, Vector4 } from 'three';

/** Advance `time` (seconds) every frame; every loaded plant shares it. */
export const wind = { time: { value: 0 } };

/**
 * A low sun behind the crowns of the first scene (src/light): the way to it, how much of this there is (0 leaves the
 * plants as they are), and its colour. Shared by every loaded plant.
 */
export const backlight = { leafSun: { value: new Vector4(0, 0, 0, 0) }, leafWarm: { value: new Color() } };

const BEND = `#include <begin_vertex>
  float windUp = clamp((transformed.y * windScale + windLift) / windHeight, 0.0, 1.0);
  vec3 windAt = modelMatrix[3].xyz;
  #ifdef USE_INSTANCING
    windAt += instanceMatrix[3].xyz;
  #endif
  float windPhase = windTime * 1.5 + windAt.x * 0.21 + windAt.z * 0.17;
  vec3 windP = transformed * windScale;
  float windShake = sin(windTime * 5.0 + windP.x * 2.3 + windP.y * 1.7 + windP.z * 2.9) * 0.02 * windUp;
  transformed.x += (sin(windPhase) * 0.011 * windHeight * windUp * windUp + windShake) / windScale;
  transformed.z += (cos(windPhase * 0.83) * 0.007 * windHeight * windUp * windUp + windShake) / windScale;`;
/** Which way from its trunk a leaf hangs, metres. */
const OUT = `
  #ifdef USE_INSTANCING
    vLeafOut = (mat3(modelMatrix) * mat3(instanceMatrix) * transformed).xz;
  #else
    vLeafOut = (mat3(modelMatrix) * transformed).xz;
  #endif`;

/** A leaf is lit the same from both sides: undo the flipped normal of back faces, or half the crown is black. */
const BOTH_SIDES = `#include <normal_fragment_begin>
  #ifdef DOUBLE_SIDED
    normal *= faceDirection;
    #ifdef USE_NORMALMAP_TANGENTSPACE
      tbn[2] *= faceDirection; // the bark's relief is laid on this one
    #endif
  #endif`;

/**
 * The sun through a leaf: looked at against the light, the thin edge of a crown glows. Bark, the right quarter of the
 * picture, does not.
 */
const THROUGH = `#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0 && defined( USE_MAP )
    float through = pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 3.0) * step(vMapUv.x, 0.75);
    reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * through * 0.3;
  #endif
  #ifdef USE_MAP
    if (leafSun.w > 0.0 && vMapUv.x < 0.75) {
      // The side of the crown that looks to the sun burns, and the light goes on into it.
      float outer = 0.18 + 0.82 * smoothstep(-1.5, 4.5, dot(vLeafOut, normalize(leafSun.xz + 1e-6)));
      float across = 0.35 + 0.65 * abs(dot(normal, (viewMatrix * vec4(leafSun.xyz, 0.0)).xyz));
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.5, 1.35, 0.5) * leafWarm * leafSun.w * outer * across * 2.6;
    }
  #endif`;
/** A leaf card seen along its edge is a thin dark needle beside the crown. */
const NEEDLES = `
  #ifdef USE_MAP
    if (leafSun.w > 0.0 && vMapUv.x < 0.75) {
      vec3 card = cross(dFdx(vViewPosition), dFdy(vViewPosition));
      float along = dot(card, vViewPosition);
      if (along * along < 0.0484 * dot(card, card) * dot(vViewPosition, vViewPosition)) discard;
    }
  #endif`;

/** Plants are quieter than their pictures: beside a lamp the leaves turned a glaring green. */
const MUTED = `#include <map_fragment>
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.21, 0.72, 0.07))), diffuseColor.rgb, 0.75) * 0.72;`;

/**
 * `height` is the plant's height in metres. The model must still be where it was loaded, at its own origin. `through`
 * lets the sun shine through the leaves, which a phone is spared.
 */
export function sway(model: Group, height: number, through = false) {
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    // Positions are stored quantised: scale and lift turn them back into metres above the ground.
    const uniforms = {
      windTime: wind.time,
      windScale: { value: mesh.matrixWorld.getMaxScaleOnAxis() },
      windLift: { value: mesh.matrixWorld.elements[13] ?? 0 },
      windHeight: { value: height },
      ...(through && backlight),
    };
    const bend = (shader: { uniforms: object; vertexShader: string }) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = `uniform float windTime, windScale, windLift, windHeight;\n${shader.vertexShader.replace(
        '#include <begin_vertex>',
        BEND,
      )}`;
    };
    for (const material of [mesh.material].flat() as Material[])
      material.onBeforeCompile = (shader) => {
        bend(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <map_fragment>', MUTED)
          .replace('#include <normal_fragment_begin>', BOTH_SIDES);
        if (!through) return;
        shader.vertexShader = `varying vec2 vLeafOut;\n${shader.vertexShader.replace(BEND, () => BEND + OUT)}`;
        shader.fragmentShader = `uniform vec4 leafSun; uniform vec3 leafWarm; varying vec2 vLeafOut;\n${shader.fragmentShader
          .replace(MUTED, () => MUTED + NEEDLES)
          .replace('#include <lights_fragment_end>', THROUGH)}`;
      };
    // The shadow moves with the plant. three itself copies the leaf picture and its cut-off onto this material.
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = bend;
    mesh.customDepthMaterial = depth;
  });
}
