// Plant shading: wind in the vertex shader (the top leans, leaves tremble, the foot stays) and leaves lit from both sides.
import type { Group, Material, Mesh } from 'three';

/** Advance `time` (seconds) every frame; every loaded plant shares it. */
export const wind = { time: { value: 0 } };

/** `height` is the plant's height in metres. The model must still be where it was loaded, at its own origin. */
export function sway(model: Group, height: number) {
  model.updateMatrixWorld(true);
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    // Positions are stored quantised: these two turn them back into metres above the ground.
    const scale = mesh.matrixWorld.getMaxScaleOnAxis();
    const lift = mesh.matrixWorld.elements[13] ?? 0;
    for (const material of [mesh.material].flat() as Material[]) {
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, {
          windTime: wind.time,
          windScale: { value: scale },
          windLift: { value: lift },
          windHeight: { value: height },
        });
        shader.vertexShader = `uniform float windTime, windScale, windLift, windHeight;\n${shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float windUp = clamp((transformed.y * windScale + windLift) / windHeight, 0.0, 1.0);
          vec3 windAt = modelMatrix[3].xyz;
          #ifdef USE_INSTANCING
            windAt += instanceMatrix[3].xyz;
          #endif
          float windPhase = windTime * 1.5 + windAt.x * 0.21 + windAt.z * 0.17;
          vec3 windP = transformed * windScale;
          float windShake = sin(windTime * 5.0 + windP.x * 2.3 + windP.y * 1.7 + windP.z * 2.9) * 0.02 * windUp;
          transformed.x += (sin(windPhase) * 0.011 * windHeight * windUp * windUp + windShake) / windScale;
          transformed.z += (cos(windPhase * 0.83) * 0.007 * windHeight * windUp * windUp + windShake) / windScale;`,
        )}`;
        // A leaf is lit the same from both sides: undo the flipped normal of back faces, or half the crown is black.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          #ifdef DOUBLE_SIDED
            normal *= faceDirection;
          #endif`,
        );
      };
    }
  });
}
