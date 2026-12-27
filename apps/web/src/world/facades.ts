// The material of every building: its wall colour, windows from the atlas, some of them lit at night.
import * as THREE from 'three';
import { atlas, FACADES, PLAIN, SIZE } from './atlas.ts';

/**
 * Turns `material` into the facade material. `night.value` from 0 (day) to 1 lights the windows; share the object to
 * change it later.
 */
export function facadeMaterial(material: THREE.Material, night: { value: number }) {
  const texture = new THREE.DataArrayTexture(atlas(), SIZE, SIZE, FACADES.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  material.defines = { ...material.defines, USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facades = { value: texture };
    shader.uniforms.night = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _facade; varying float vFacade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = _facade;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray facades; uniform float night; varying float vFacade; float glass; float building;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // The layer of the atlas, and above it a number of the building's own.
        float kind = floor(vFacade + 0.5);
        building = floor(kind / 16.0);
        vec4 drawn = texture(facades, vec3(vUv, kind - building * 16.0));
        // Below the ground line there is only wall.
        if (vUv.y < 0.0) drawn = vec4(${(PLAIN / 255).toFixed(4)}, 0.0, 0.0, 1.0);
        glass = drawn.g;
        diffuseColor.rgb = mix(diffuseColor.rgb * drawn.r * ${(255 / PLAIN).toFixed(4)}, vec3(0.03, 0.05, 0.08), glass);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.15, glass);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float lit = step(0.6, fract(sin(dot(floor(vUv) + building * 7.0, vec2(12.9898, 78.233))) * 43758.5453));
        totalEmissiveRadiance += night * glass * lit * vec3(1.0, 0.72, 0.38);`,
      );
  };
  return material;
}
