/**
 * How every vehicle of the street fleet drives. Keys are the keys of pipeline/cars/cars.json.
 *
 * Geometry is measured on the models (pipeline/cars -> vehicles.json), so that wheels and physics agree.
 * Mass, acceleration, top speed and turning circle come from public specification pages (auto-data.net,
 * carnewschina.com, isuzu.com.tr, en.yutong.com, MAN data sheets) and are estimates where those publish nothing
 * (Labo, Matiz, Nexia 3, the buses and the truck under load).
 */
export interface VehicleSpec {
  /** Its asset code starts with `bus-`, not `car-`. */
  bus?: boolean;
  /** Kerb mass plus driver; buses and the truck half loaded. kg */
  mass: number;
  /** Speed (km/h) and the seconds it takes from standing. */
  accel: [number, number];
  /** km/h */
  top: number;
  /** Full pedal deceleration on dry asphalt, m/s². */
  brake: number;
  /** Kerb to kerb, metres. */
  circle: number;
  /** Share of the weight on the front axle. */
  front: number;
  /** Tyre friction. */
  grip: number;
  /** The most it pulls away with, m/s²: a bus does not use its grip for that, its passengers stand. */
  launch?: number;
  /** Drag coefficient times frontal area, m². */
  drag: number;
  /** Front and rear axle, metres from the middle of the model, forward positive. */
  axles: [number, number];
  /** Distance between left and right wheel. */
  track: number;
  /** Wheel radius. */
  wheel: number;
  /** Length, width, height. */
  size: [number, number, number];
  /** A bus's doors, all on its right side: each from and to, metres from the middle, forward positive. */
  doors?: [number, number][];
}

const car = { brake: 9.3, grip: 1.05, drag: 0.65, front: 0.6 };
const small = { brake: 8.6, grip: 1, drag: 0.66, front: 0.6 };
const bus = { bus: true, brake: 6, grip: 0.82, drag: 4.8, front: 0.37, launch: 1.2 };

// biome-ignore format: one vehicle per line reads as a table
export const VEHICLES = {
  gentra: { ...car, mass: 1320, accel: [100, 11.9], top: 180, circle: 10.4, axles: [1.41, -1.2], track: 1.47, wheel: 0.3, size: [4.5, 1.73, 1.4] },
  cobalt: { ...car, mass: 1235, accel: [100, 11.7], top: 170, circle: 10.5, axles: [1.37, -1.32], track: 1.5, wheel: 0.32, size: [4.48, 1.74, 1.54] },
  nexia2: { ...small, mass: 1050, accel: [100, 13], top: 170, circle: 9.8, drag: 0.6, axles: [1.32, -1.18], track: 1.43, wheel: 0.3, size: [4.52, 1.66, 1.45] },
  damas: { ...small, mass: 950, accel: [100, 24.5], top: 115, circle: 8.6, front: 0.5, grip: 0.95, drag: 1.2, axles: [0.82, -1.06], track: 1.22, wheel: 0.28, size: [3.49, 1.4, 1.93] },
  labo: { ...small, mass: 850, accel: [100, 25], top: 110, circle: 8.8, front: 0.52, grip: 0.95, drag: 1.25, axles: [0.9, -1.07], track: 1.22, wheel: 0.28, size: [3.67, 1.4, 1.93] },
  spark: { ...small, mass: 1020, accel: [100, 12.1], top: 164, circle: 9.9, axles: [1.07, -1.36], track: 1.42, wheel: 0.28, size: [3.64, 1.6, 1.51] },
  matiz: { ...small, mass: 860, accel: [100, 17], top: 144, circle: 9, axles: [1.1, -1.25], track: 1.31, wheel: 0.27, size: [3.5, 1.5, 1.46] },
  taksi: { ...car, mass: 1260, accel: [100, 11.7], top: 170, circle: 10.5, axles: [1.37, -1.32], track: 1.5, wheel: 0.32, size: [4.48, 1.74, 1.54] },
  tracker: { ...car, mass: 1330, accel: [100, 9.4], top: 185, circle: 10.6, drag: 0.8, axles: [1.25, -1.29], track: 1.54, wheel: 0.32, size: [4.27, 1.79, 1.6] },
  onix: { ...car, mass: 1165, accel: [100, 10.1], top: 180, circle: 10.6, axles: [1.36, -1.22], track: 1.5, wheel: 0.32, size: [4.47, 1.73, 1.7] },
  songplus: { ...car, mass: 1995, accel: [100, 8.5], top: 175, circle: 11.3, drag: 0.85, front: 0.52, axles: [1.44, -1.32], track: 1.62, wheel: 0.35, size: [4.71, 1.89, 1.69] },
  chazor: { ...car, mass: 1655, accel: [100, 7.9], top: 180, circle: 11, front: 0.55, axles: [1.39, -1.35], track: 1.67, wheel: 0.34, size: [4.78, 1.84, 1.53] },
  nexia3: { ...small, mass: 1195, accel: [100, 12.2], top: 176, circle: 10.1, axles: [1.31, -1.14], track: 1.39, wheel: 0.29, size: [4.33, 1.69, 1.5] },
  malibu: { ...car, mass: 1495, accel: [100, 8.9], top: 200, circle: 11.4, axles: [1.49, -1.32], track: 1.59, wheel: 0.33, size: [4.93, 1.85, 1.49] },
  // Of no maker: a mid-engined V12 drawn for this game, held to what the streets and the server's checks bear.
  solenne: { ...car, mass: 1580, accel: [100, 3.6], top: 205, brake: 10.8, circle: 11.8, front: 0.43, grip: 1.35, drag: 0.7, axles: [1.38, -1.37], track: 1.66, wheel: 0.34, size: [4.84, 2.04, 1.16] },
  transit: { mass: 2350, accel: [100, 16], top: 150, brake: 8, circle: 13.3, front: 0.52, grip: 0.95, drag: 1.6, axles: [1.72, -1.59], track: 1.69, wheel: 0.36, size: [5.53, 2.06, 2.76] },
  isuzu: { mass: 5500, accel: [60, 15], top: 100, brake: 6.5, circle: 14.5, front: 0.4, grip: 0.85, launch: 1.5, drag: 3.6, axles: [2.43, -1.3], track: 1.66, wheel: 0.39, size: [7.2, 2.2, 2.56] },
  yutong: { ...bus, mass: 14500, accel: [50, 13], top: 80, circle: 23, axles: [2.99, -3.23], track: 2.1, wheel: 0.49, size: [12.87, 2.55, 3.23], doors: [[4.12, 5.22], [-2.06, -0.63]] },
  man: { ...bus, mass: 13500, accel: [50, 15], top: 85, circle: 21.8, axles: [3.09, -2.75], track: 2.06, wheel: 0.48, size: [12, 2.55, 3.23], doors: [[3.94, 5.22], [-1.12, 0.27]] },
  citiport: { ...bus, mass: 13000, accel: [50, 15], top: 90, circle: 22, axles: [2.95, -3.18], track: 2.1, wheel: 0.47, size: [11.8, 2.55, 3.05], doors: [[3.89, 5.17], [-1.66, -0.19]] },
} satisfies Record<string, VehicleSpec>;
export type VehicleKey = keyof typeof VEHICLES;

const G = 9.81;
export const rolling = (spec: VehicleSpec) => 0.012 * spec.mass * G;
export const aero = (spec: VehicleSpec) => 0.6 * spec.drag;

/**
 * Pulling force of the engine: `force` at low speed (traction and first gear), `power / speed` above it.
 * The power at the wheels is solved so that the published acceleration comes out; gear changes and losses are in it.
 */
export function engine(spec: VehicleSpec) {
  const [kmh, seconds] = spec.accel;
  const v = kmh / 3.6;
  // Low speed pull: at least 1.3 times the average acceleration that has to come out.
  const force = spec.mass * Math.max(Math.min(spec.launch ?? 4.5, 0.4 * G * spec.grip), (1.3 * v) / seconds);
  const time = (power: number) => {
    const STEPS = 200;
    let t = 0;
    for (let i = 0; i < STEPS; i++) {
      const s = ((i + 0.5) / STEPS) * v;
      const a = (Math.min(force, power / s) - rolling(spec) - aero(spec) * s * s) / spec.mass;
      if (a <= 0) return Number.POSITIVE_INFINITY;
      t += v / STEPS / a;
    }
    return t;
  };
  let [low, high] = [0, 2e6];
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (time(mid) > seconds) low = mid;
    else high = mid;
  }
  return { force, power: high };
}

/** Full lock of the front wheels (radians) that gives the turning circle of the outer front wheel. */
export function lock(spec: VehicleSpec) {
  const base = spec.axles[0] - spec.axles[1];
  const rear = Math.sqrt((spec.circle / 2) ** 2 - base ** 2) - spec.track / 2; // radius the middle of the rear axle runs on
  return Math.atan(base / rear);
}

/** The suspension: travel to rest in metres, the springs, and how far the car's weight presses them in. */
export const REST = 0.3,
  STIFFNESS = 34,
  SAG = 9.81 / (4 * STIFFNESS);

/** Height of the body origin of a vehicle above the road at standstill: what a position sent to others includes. */
export const rideFor = (wheel: number) => 0.05 + REST - SAG + wheel;
export const rideOf = (model: VehicleKey) => rideFor(VEHICLES[model].wheel);
