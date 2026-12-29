// Sends the meshes of arrived tiles to the graphics card one a frame: a whole tile, or several that arrived together,
// held a frame of a weak phone for tens of milliseconds.
import * as THREE from 'three';

export function createUploads() {
  const waiting: [THREE.Mesh, () => void][] = [];
  let now: [THREE.Mesh, () => void][] = [];
  return {
    /** Call once a frame, before the picture is drawn; `most` meshes go, more than one where a held frame is not seen. */
    step(most = 1) {
      for (const [mesh, done] of now) {
        mesh.visible = false;
        mesh.frustumCulled = true;
        mesh.geometry.setDrawRange(0, Infinity);
        done();
      }
      now = waiting.splice(0, most);
      for (const [mesh] of now) {
        // Drawn with nothing in it, wherever the camera looks: its buffers go to the card and nothing is seen yet.
        mesh.visible = true;
        mesh.frustumCulled = false;
        mesh.geometry.setDrawRange(0, 0);
      }
    },
    /** Takes a group that is in the scene; resolves when all its meshes are on the card, the group hidden and whole. */
    async add(group: THREE.Object3D) {
      const meshes: THREE.Mesh[] = [];
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) meshes.push(o);
      });
      for (const mesh of meshes) mesh.visible = false;
      group.visible = true;
      await Promise.all(meshes.map((mesh) => new Promise<void>((done) => waiting.push([mesh, done]))));
      group.visible = false;
      for (const mesh of meshes) mesh.visible = true;
    },
  };
}
