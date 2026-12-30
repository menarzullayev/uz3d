// The scene has depth: its camera leans after the pointer, or after the hand that tilts the phone, and goes on looking at
// the same thing, so that what is near slides over what is far.
import * as THREE from 'three';

/** Metres to the side and up at the very edge of the screen: the eye is low, and must stay above the road. */
const [SIDE, UP] = [0.7, 0.25];
/** Degrees of tilt that count as the edge. */
const TILT = 18;
const clamp = (v: number) => THREE.MathUtils.clamp(v, -1, 1);

export function createLean(on: () => boolean) {
  const want = new THREE.Vector2();
  const now = new THREE.Vector2();
  let held: [number, number] | undefined;
  const point = (e: PointerEvent) => {
    // A finger is there to press: a phone leans by its tilt.
    if (e.pointerType !== 'touch') want.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  };
  const tilt = ({ beta, gamma }: DeviceOrientationEvent) => {
    if (beta === null || gamma === null) return; // a computer without the sensor says so once
    // As it was held at first is straight; in a turned phone the two angles change places.
    const angle = ((globalThis.screen?.orientation?.angle ?? 0) * Math.PI) / 180;
    held ??= [beta, gamma];
    const [b, g] = [beta - held[0], gamma - held[1]];
    want.set(
      clamp((g * Math.cos(angle) + b * Math.sin(angle)) / TILT),
      clamp((b * Math.cos(angle) - g * Math.sin(angle)) / TILT),
    );
  };
  addEventListener('pointermove', point);
  addEventListener('deviceorientation', tilt);
  return {
    /** Moves the eye for this frame; what it looks at stays. */
    move(eye: THREE.Vector3, aim: THREE.Vector3, dt: number) {
      if (on()) now.lerp(want, 1 - Math.exp(-dt * 3));
      else now.set(0, 0);
      const [x, z] = [aim.x - eye.x, aim.z - eye.z];
      const far = Math.hypot(x, z) || 1;
      eye.x -= (z / far) * now.x * SIDE;
      eye.z += (x / far) * now.x * SIDE;
      eye.y += now.y * UP;
    },
    stop() {
      removeEventListener('pointermove', point);
      removeEventListener('deviceorientation', tilt);
    },
  };
}
