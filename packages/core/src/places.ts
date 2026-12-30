/**
 * The three known places a visit opens at (apps/web/src/scene), and where the car stands there: metres from the middle of
 * the city, x to the east and z to the south; yaw in rad, 0 is +z. The server starts a newcomer at the one they saw.
 */
export const SCENE_CARS = {
  tower: { x: 640, z: -4260, yaw: -0.15 },
  temur: { x: 22, z: 146, yaw: 1.48 },
  chorsu: { x: -3828, z: -1688, yaw: 1.59 },
} as const;
export type PlaceName = keyof typeof SCENE_CARS;
export const PLACE_NAMES = Object.keys(SCENE_CARS) as [PlaceName, ...PlaceName[]];
