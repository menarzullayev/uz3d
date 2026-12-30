// While the picture gives way to the live frame, the camera is exactly the picture's (`frame()`), however far the
// scene's own camera has played by then; afterwards it glides over to it. So nothing doubles or jumps.
import * as THREE from 'three';
import { frame, type Place } from '../scene/places.ts';

/** Seconds of the picture's fading (scene.css), and then of the glide to the scene's camera. */
export const [FADE, GLIDE] = [1.3, 4];

export function holdFrame(place: Place, ground: () => number, now = () => performance.now()) {
  let since: number | undefined;
  const [look, turn, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
  return {
    /** The picture has begun to go. */
    release() {
      since = now();
    },
    /** Before a picture is drawn, the last word on the camera; false once it has nothing left to say. */
    apply(camera: THREE.PerspectiveCamera): boolean {
      const past = since === undefined ? 0 : (now() - since) / 1000;
      const home = THREE.MathUtils.smootherstep(past, FADE, FADE + GLIDE);
      // On a touch screen held upright the stage lifts the frame (engine/stage.ts), which the picture does not: the
      // lift comes in with the glide. `view` keeps the stage's own figure; only the matrix gets the share of it.
      const view = camera.view?.enabled ? camera.view : undefined;
      if (view) {
        const lift = view.offsetY;
        view.offsetY = lift * home;
        camera.updateProjectionMatrix();
        view.offsetY = lift;
      }
      if (home === 1) return false;
      const { eye, aim } = frame(place, ground(), camera.aspect);
      camera.position.lerpVectors(eye, camera.position, home);
      // not `slerpQuaternions` with the camera's own as the target: that always gives the first one
      camera.quaternion.slerp(turn.setFromRotationMatrix(look.lookAt(eye, aim, up)), 1 - home);
      camera.updateMatrixWorld();
      return true;
    },
  };
}
