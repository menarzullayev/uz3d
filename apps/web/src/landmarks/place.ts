// Where a landmark stands and when it swaps to a coarser level.
import { type AssetEntry, type Tier, toWorld } from '@uz3d/core';
import * as THREE from 'three';

/** Level distances grow with the model's size; phones swap earlier. */
export function reaches(size: number[], tier: Tier) {
  const reach = Math.max(20, ...size) * (tier === 'low' ? 0.6 : 1);
  return [0, reach * 3, reach * 9];
}

export function placeLandmark(entry: AssetEntry, levels: THREE.Object3D[], tier: Tier, ground = 0) {
  const lod = new THREE.LOD();
  const distances = reaches(entry.size!, tier);
  for (const [i, level] of levels.entries()) lod.addLevel(level, distances[i] ?? distances.at(-1)!);
  const { x, z } = toWorld(entry.place!.lon, entry.place!.lat);
  lod.position.set(x, ground, z);
  lod.rotation.y = THREE.MathUtils.degToRad(entry.place!.yaw);
  lod.name = entry.code;
  return lod;
}
