// What head lamps throw on the road at night: one real light for the player's car, soft patches of light for the rest.
import * as THREE from 'three';
import { airUniforms } from '../engine/shared.ts';

/** By this much night (`day.dark`) the lamps come on. */
export const DUSK = 0.25;
/** Patches at once: the twenty nearest cars of the traffic and, where there is no real light, the player's own. */
export const PATCHES = 21;
const WARM = 0xfff2c8;
/** How far a patch reaches ahead of the bumper, m. */
const REACH = 25;

/** Light in the alpha channel: a fan, brightest 5 to 9 m ahead, that fades to a rounded end. Row 0 is the far end. */
function glow() {
  const W = 32,
    H = 64,
    data = new Uint8Array(W * H * 4).fill(255);
  for (let row = 0; row < H; row++)
    for (let column = 0; column < W; column++) {
      const along = 1 - row / (H - 1),
        across = ((column + 0.5) / W) * 2 - 1,
        side = Math.max(0, 1 - (across / (0.35 + 0.65 * along)) ** 2),
        { smoothstep } = THREE.MathUtils,
        far = along * REACH;
      // squared: the eye takes an even fade for a flat patch with an edge
      data[(row * W + column) * 4 + 3] =
        255 * side ** 2 * smoothstep(far, 0, 5) * (1 - smoothstep(far + 7 * across ** 2, 7, REACH)) ** 2;
    }
  const texture = new THREE.DataTexture(data, W, H);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The own car's lamp: its height, where it looks (RUN ahead of the nose, at AIM), and the slope of its axis. */
const LAMP = 1.3,
  AIM = -0.8,
  RUN = 14,
  PITCH = Math.atan2(LAMP - AIM, RUN + 0.3);
const CONE = 'float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );';
/**
 * A low beam's cut-off, written into three's own spot light (the game has no other): a cone lights posts and walls far
 * ahead from top to bottom, a low beam stays under a line. Full light up to 0.6 m above the road, a twelfth of it from
 * 1 m, measured as the car stands, so that a slope moves the line with it.
 */
export function cutOff(chunks: { lights_pars_begin: string }) {
  if (chunks.lights_pars_begin.includes('beamUp')) return;
  if (!chunks.lights_pars_begin.includes(CONE))
    throw new Error('three draws spot lights in another way now: look at cutOff');
  chunks.lights_pars_begin = chunks.lights_pars_begin.replace(
    CONE,
    `${CONE}
		vec3 beamUp = normalize( viewMatrix[ 1 ].xyz - spotLight.direction * dot( viewMatrix[ 1 ].xyz, spotLight.direction ) );
		float overLamp = ${Math.cos(PITCH).toFixed(4)} * dot( - lVector, beamUp ) - ${Math.sin(PITCH).toFixed(4)} * dot( lVector, spotLight.direction );
		spotAttenuation *= 1.0 - 0.92 * smoothstep( -0.7, -0.3, overLamp );`,
  );
}

/** `ground` is the height of the road at a place, where it is known. `real` adds the light itself (mid and high). */
export function createBeams(scene: THREE.Scene, real: boolean, ground: (x: number, z: number) => number | undefined) {
  // Made at the start and never removed: a light that appears makes every shader compile again.
  const spot = real ? new THREE.SpotLight(WARM, 0, 60, 0.55, 0.8, 1.1) : undefined;
  if (spot) {
    cutOff(THREE.ShaderChunk);
    scene.add(spot, spot.target);
  }
  const material = new THREE.MeshBasicMaterial({
    color: WARM,
    map: glow(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    fog: false,
  });
  // One unit long from the origin along +z, flat.
  const patches = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5),
    material,
    PATCHES,
  );
  patches.frustumCulled = false;
  patches.count = 0;
  scene.add(patches);
  const near = new THREE.Vector3(),
    far = new THREE.Vector3(),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(0, 0, 0, 'YXZ'),
    S = new THREE.Vector3();
  return {
    /** Before the patches of a frame; `dark` is `day.dark`. */
    begin(dark: number) {
      patches.count = 0;
      // where the street's own light is drawn (mid and up) a third is enough, and the asphalt shows through it
      // on snow, which is white by itself, as little
      const much = real ? 0.25 : 0.75 - 0.5 * airUniforms.air.value.z;
      material.opacity = much * THREE.MathUtils.smoothstep(dark, DUSK, 0.7);
    },
    /** The patch before a car that stands at `car`, wheels on the road at y = 0, looking along +z. */
    patch(car: THREE.Matrix4, length: number, width: number) {
      if (patches.count >= PATCHES) return;
      near.set(0, 0, length / 2).applyMatrix4(car);
      far.set(0, 0, length / 2 + REACH).applyMatrix4(car);
      // Along the road where it is known, else as the car stands.
      const [a, b] = [ground(near.x, near.z), ground(far.x, far.z)];
      if (a !== undefined && b !== undefined) [near.y, far.y] = [a, b];
      const flat = Math.hypot(far.x - near.x, far.z - near.z);
      E.set(-Math.atan2(far.y - near.y, flat), Math.atan2(far.x - near.x, far.z - near.z), 0);
      near.y += 0.08;
      M.compose(near, Q.setFromEuler(E), S.set(width * 4, 1, REACH));
      patches.setMatrixAt(patches.count++, M);
      patches.instanceMatrix.needsUpdate = true;
    },
    /** The real light of the player's car; dark without one. */
    lamp(car: THREE.Matrix4 | undefined, length: number) {
      if (!spot) return;
      spot.intensity = car ? 220 : 0;
      if (!car) return;
      // Higher than a real lamp: from there the light only grazes the asphalt and hardly shows on it.
      spot.position.set(0, LAMP, length / 2 - 0.3).applyMatrix4(car);
      spot.target.position.set(0, AIM, length / 2 + RUN).applyMatrix4(car);
    },
  };
}
