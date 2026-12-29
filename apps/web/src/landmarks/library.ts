// Loads models built by pipeline/assets: the detail levels of one registry entry for one quality tier.
import type { AssetEntry, Tier } from '@uz3d/core';
import { type Group, type Mesh, MeshLambertMaterial, type MeshStandardMaterial, type WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { sway } from './wind.ts';

/**
 * Leaves do not shine. With a highlight, a crown between the eye and a lamp turned grey-white: at that grazing angle
 * the reflection outshines the dark leaf many times over. The plain material has none, and costs less.
 */
export function cheapen(model: Group) {
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const { color, map, normalMap, normalScale, side, alphaTest, vertexColors, transparent, opacity } =
      mesh.material as MeshStandardMaterial;
    mesh.material = new MeshLambertMaterial({
      ...{ color, map, normalMap, normalScale, side, alphaTest, vertexColors, transparent, opacity },
    });
  });
}

/** `assets` and `basis` are where the model files and the texture transcoder are served from. */
export function createLibrary(renderer: WebGLRenderer, assets = 'assets/', basis = 'basis/') {
  const ktx2 = new KTX2Loader().setTranscoderPath(basis).detectSupport(renderer);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  return {
    /** Near to far. Every mesh casts and receives shadows; plants move in the wind (see wind.ts). */
    load(entry: AssetEntry, tier: Tier): Promise<Group[]> {
      return Promise.all(
        entry.files[tier].map(async (file) => {
          const { scene } = await loader.loadAsync(assets + file.path);
          scene.traverse((o) => {
            o.castShadow = o.receiveShadow = true;
          });
          if (entry.kind === 'plant') {
            cheapen(scene);
            // A phone is spared the sunlight through the leaves; one page draws one tier, so its programs are never mixed.
            sway(scene, entry.size?.[2] ?? 1, tier !== 'low');
          }
          return scene;
        }),
      );
    },
  };
}
