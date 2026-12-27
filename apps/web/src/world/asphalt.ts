// The material of the roads: a little grain, and the lane lines drawn from what each vertex says about its road.
import type * as THREE from 'three';

/**
 * Turns `material` into the road material. The mesh gives uv = (lanes from the left edge, metres along) and `_code` =
 * lanes forward + 16 x lanes backward, 0 where nothing is painted.
 */
export function roadMaterial(material: THREE.Material) {
  material.defines = { ...material.defines, USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _code; varying float vCode;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCode = _code;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCode;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Stones of a quarter metre, gone before they would shimmer.
        float grain = fract(sin(dot(floor(vUv * vec2(12.0, 4.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        // Kerbs, decks, bars and the far levels have no uv: they get none.
        diffuseColor.rgb *= 1.0 + 0.18 * grain * step(1e-4, vUv.x + vUv.y) * (1.0 - smoothstep(0.05, 0.2, fwidth(vUv.y)));

        float code = floor(vCode + 0.5);
        if (code > 0.0) {
          float back = floor(code / 16.0);
          float lanes = back + code - back * 16.0;
          float soft = fwidth(vUv.x);
          // The nearest border between lanes and how far it is, in lanes.
          float border = floor(vUv.x + 0.5);
          float off = abs(vUv.x - border);
          float mark = 0.0;
          if (border > 0.5 && border < lanes - 0.5) {
            float thin = 1.0 - smoothstep(0.02, 0.02 + soft, off);
            if (back > 0.5 && abs(border - back) < 0.5)
              // Between the two directions: one solid line, two on a wide road.
              mark = lanes > 3.5 ? step(0.025, off) * (1.0 - smoothstep(0.065, 0.065 + soft, off)) : thin;
            else mark = thin * step(fract(vUv.y / 9.0), 0.34);
          }
          float edge = min(abs(vUv.x - 0.07), abs(vUv.x - lanes + 0.07));
          if (lanes > 1.5) mark = max(mark, 1.0 - smoothstep(0.018, 0.018 + soft, edge));
          mark *= 1.0 - smoothstep(0.12, 0.35, soft);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62), mark);
        }`,
      );
  };
  return material;
}
