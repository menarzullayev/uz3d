// The places a visit opens at, and how the camera frames each: low and near behind the car, with what everybody knows of
// Tashkent beyond it. Pure numbers, no picture, so that they can be tested alone.
import { PLACE_NAMES, type PlaceName, SCENE_CARS } from '@uz3d/core';
import * as THREE from 'three';

export interface Place {
  /** Where the car stands and which way it looks, metres and rad (0 is +z). */
  car: { x: number; z: number; yaw: number };
  /** What one is to recognize: its middle, how high above the car's ground the camera aims, and how high its top is. */
  sight: { x: number; z: number; aim: number; top: number };
  /** The eye from the car, seen towards the sight: metres back, to the right (left when negative) and up. */
  eye: { back: number; right: number; up: number };
}

export const PLACES = {
  tower: {
    car: SCENE_CARS.tower,
    sight: { x: 428, z: -3823, aim: 120, top: 375 },
    eye: { back: 9, right: -3, up: 1.3 },
  },
  temur: {
    car: SCENE_CARS.temur,
    sight: { x: 120, z: 128, aim: 9, top: 28 },
    eye: { back: 8.5, right: 3, up: 1.8 },
  },
  chorsu: {
    car: SCENE_CARS.chorsu,
    sight: { x: -3712, z: -1690, aim: 11, top: 34 },
    eye: { back: 8.5, right: 2.6, up: 1.5 },
  },
} satisfies Record<PlaceName, Place>;
export type { PlaceName };
export const isPlace = (name: string | null): name is PlaceName => !!name && Object.hasOwn(PLACES, name);

/** The place this visit opens at, if it opens with a scene at all. */
export const openingOf = (params: URLSearchParams): PlaceName | undefined => {
  const asked = params.get('scene');
  return isPlace(asked) ? asked : undefined;
};

/** Each visit opens at the next place. */
export const placeOf = (visit: number): PlaceName => PLACE_NAMES[visit % PLACE_NAMES.length];

/** The hour every scene is lit by, whatever the city's: the sun goes down. */
export const SUNSET = 18.5;
/** The hour to light the scene by when `part` (0..1) of the camera's flight is over: on through the day to the city's. */
export const hourOf = (part: number, city: number) =>
  (SUNSET + ((((city - SUNSET) % 24) + 24) % 24) * THREE.MathUtils.smootherstep(part, 0, 1)) % 24;

/**
 * Where the camera stands and what it looks at, on ground `y` metres high. In a tall picture it steps back and behind the
 * car, or the car would be cut off.
 */
export function frame({ car, sight, eye }: Place, y: number, aspect: number) {
  const way = new THREE.Vector3(sight.x - car.x, 0, sight.z - car.z).normalize();
  const narrow = THREE.MathUtils.clamp((1.6 - aspect) / 1.1, 0, 1);
  const back = eye.back + 4 * narrow;
  const right = eye.right * (1 - 0.75 * narrow);
  return {
    eye: new THREE.Vector3(car.x - way.x * back - way.z * right, y + eye.up, car.z - way.z * back + way.x * right),
    aim: new THREE.Vector3(sight.x, y + sight.aim, sight.z),
  };
}
