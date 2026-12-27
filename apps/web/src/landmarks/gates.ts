// The flap gates of a station: two leaves close each way through, and draw back into their posts when someone comes.
import * as THREE from 'three';

/** One way through, as `assets/places/<code>.json` gives it: its middle, the turn of the hall and its width. */
export interface Gate {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
}

/** Metres from the camera, which trails the walker by 4 m, within which a gate is open. */
const NEAR = 6.5;
/** A leaf goes its whole way in a third of a second. */
const SPEED = 3;
/** What is left of a leaf in its post when it is open. */
const STUB = 0.06;

export function createGates(gates: Gate[]) {
  // One leaf, a metre long from its post along +x.
  const geometry = new THREE.BoxGeometry(1, 0.55, 0.04).translate(0.5, 0, 0);
  const material = new THREE.MeshBasicMaterial({ color: '#4f9fd6', fog: false });
  const mesh = new THREE.InstancedMesh(geometry, material, gates.length * 2);
  // The leaves change length: the bounds taken once would not hold them.
  mesh.frustumCulled = false;
  /** 1 shut, 0 open. */
  const shut = gates.map(() => 1);
  const leaf = new THREE.Object3D();
  const set = (i: number) => {
    const { x, y, z, yaw, width } = gates[i];
    for (const [j, side] of [-1, 1].entries()) {
      // From the post on this side towards the middle.
      leaf.position.set(x + ((side * width) / 2) * Math.cos(yaw), y, z - ((side * width) / 2) * Math.sin(yaw));
      leaf.rotation.y = side < 0 ? yaw : yaw + Math.PI;
      leaf.scale.x = (width / 2) * Math.max(STUB, shut[i]);
      leaf.updateMatrix();
      mesh.setMatrixAt(2 * i + j, leaf.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  for (const i of gates.keys()) set(i);
  return {
    mesh,
    update(dt: number, eye: { x: number; z: number }) {
      for (const [i, { x, z }] of gates.entries()) {
        const goal = Math.hypot(eye.x - x, eye.z - z) < NEAR ? 0 : 1;
        if (shut[i] === goal) continue;
        shut[i] = goal ? Math.min(1, shut[i] + dt * SPEED) : Math.max(0, shut[i] - dt * SPEED);
        set(i);
      }
    },
  };
}
