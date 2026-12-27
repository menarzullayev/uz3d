// Places one can enter. Their inside is drawn only while the camera is in or close to it, unlit, so that it looks the
// same by day and by night.
import * as THREE from 'three';
import type { Gate } from './gates.ts';

/** The walk data of `assets/places/<code>.json`, as far as drawing needs it. */
export interface Place {
  models: { hall: string; street?: string };
  /** The camera height under which the inside may be seen. */
  top: number;
  doors: { street: { x: number; z: number } }[];
  /** Floor triangles, x, y, z per corner. */
  decks: number[];
  /** The ways through a line of gates, which open for whoever comes. */
  gates?: Gate[];
}

/** Unlit, with the shade of a lamp high overhead baked into the vertex colours. Call once per loaded model. */
export function lit(model: THREE.Object3D) {
  const lamp = new THREE.Vector3(0.3, 1, 0.2).normalize();
  const normal = new THREE.Vector3();
  model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = false;
    const { map, color, vertexColors } = mesh.material as THREE.MeshStandardMaterial;
    const { normal: normals, color: colours } = mesh.geometry.attributes;
    if (vertexColors)
      for (let i = 0; i < colours.count; i++) {
        const shade = 0.82 + 0.18 * normal.fromBufferAttribute(normals, i).dot(lamp);
        colours.setXYZ(i, colours.getX(i) * shade, colours.getY(i) * shade, colours.getZ(i) * shade);
      }
    mesh.material = new THREE.MeshBasicMaterial({ map, color, vertexColors, fog: false });
  });
}

/** Metres beside its floor from which the inside is still drawn: a chase camera may graze a wall. */
const CLOSE = 2;

/**
 * True while `eye` is under the roof and over the floor of the place. Not the square around it: from the street in
 * front of a hall above the ground none of the inside is seen, and drawing it would cost a phone for nothing.
 */
export function within(place: Place, eye: { x: number; y: number; z: number }) {
  if (eye.y > place.top) return false;
  const { decks } = place;
  for (let i = 0; i < decks.length; i += 9) {
    // Over the triangle (the point is on one side of all three edges) or close to one of them.
    let [left, right] = [false, false];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [i + 3 * k, i + 3 * ((k + 1) % 3)];
      const [dx, dz] = [decks[b] - decks[a], decks[b + 2] - decks[a + 2]];
      const [px, pz] = [eye.x - decks[a], eye.z - decks[a + 2]];
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(px - t * dx, pz - t * dz) <= CLOSE) return true;
      left ||= dx * pz > dz * px;
      right ||= dx * pz < dz * px;
    }
    if (left !== right) return true;
  }
  return false;
}

/** True when the inside has to be loaded: the camera is near a door, or already inside. */
export function wanted(place: Place, eye: { x: number; y: number; z: number }) {
  return within(place, eye) || place.doors.some(({ street }) => Math.hypot(street.x - eye.x, street.z - eye.z) < 60);
}
