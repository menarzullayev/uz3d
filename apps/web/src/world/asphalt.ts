// The material of the roads: a little grain, and the lane lines drawn from what each vertex says about its road.
import type * as THREE from 'three';

/** A smooth random value between 0 and 1 for every point, changing once a unit. */
const NOISE = `float dot1(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot1(i), dot1(i + vec2(1.0, 0.0)), f.x), mix(dot1(i + vec2(0.0, 1.0)), dot1(i + 1.0), f.x), f.y);
}`;

/**
 * Turns `material` into the road material. The mesh gives uv = (lanes from the left edge, metres along) and `_code` =
 * lanes forward + 16 x lanes backward, 0 where nothing is painted.
 */
export function roadMaterial(material: THREE.Material) {
  // Rain stands on the ground in pools, and less snow stays where cars drive (engine/shared.ts).
  material.defines = { ...material.defines, USE_UV: '', PUDDLES: '', SNOW_PART: '0.7' };
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _code; varying float vCode;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCode = _code;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vCode;\n${NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Stones of some 8 cm (uv.x counts lanes of about 3.3 m), soft at the edges and gone before they would shimmer.
        float grain = noise(vUv * vec2(40.0, 12.0)) - 0.5;
        // Kerbs, decks, bars and the far levels have no uv: they get none.
        float pixel = max(fwidth(vUv.y), 3.3 * fwidth(vUv.x)); // metres, along or across the road
        diffuseColor.rgb *= 1.0 + 0.22 * grain * step(1e-4, vUv.x + vUv.y) * (1.0 - smoothstep(0.02, 0.07, pixel));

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

/**
 * The road material for the whole ground of a tile in one mesh: terrain, flat areas and roads, drawn in one call. The
 * mesh gives `_layer`, what lies on what: each step comes a hair nearer, so that it covers what is under it from any
 * distance, in whatever order the triangles come. Where nothing is painted, uv and `_code` are 0.
 */
export function groundMaterial(material: THREE.Material) {
  const road = roadMaterial(material).onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    road.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _layer;')
      // A step of the depth buffer for each layer: less than what lies on the ground (cars' lights, shadows) takes.
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngl_Position.z -= _layer * 1.2e-7 * gl_Position.w;',
      );
  };
  return material;
}
