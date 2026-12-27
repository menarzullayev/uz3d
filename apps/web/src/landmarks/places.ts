// Places one can enter. Their inside lies under the ground: it is drawn only while the camera is down there, unlit,
// so that it looks the same by day and by night.
import * as THREE from 'three';

/** The walk data of `assets/places/<code>.json`, as far as drawing needs it. */
export interface Place {
  models: { hall: string; street: string };
  /** The camera height under which the inside may be seen. */
  top: number;
  doors: { street: { x: number; z: number } }[];
  /** Floor triangles, x, y, z per corner. */
  decks: number[];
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

/** True while `eye` is under the street over the place or close beside it: a chase camera trails the walker. */
export function within(place: Place, eye: { x: number; y: number; z: number }) {
  if (eye.y > place.top) return false;
  const { decks } = place;
  const near = (axis: 0 | 2, at: number) => {
    let [min, max] = [Infinity, -Infinity];
    for (let i = axis; i < decks.length; i += 3) [min, max] = [Math.min(min, decks[i]), Math.max(max, decks[i])];
    return at > min - 12 && at < max + 12;
  };
  return near(0, eye.x) && near(2, eye.z);
}

/** True when the inside has to be loaded: the camera is near a door, or already inside. */
export function wanted(place: Place, eye: { x: number; y: number; z: number }) {
  return within(place, eye) || place.doors.some(({ street }) => Math.hypot(street.x - eye.x, street.z - eye.z) < 60);
}
