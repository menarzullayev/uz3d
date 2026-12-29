// The ways of the opening's camera, all of which end behind one's own car. Pure numbers, no picture, so that they can be
// tested alone.
import * as THREE from 'three';

/** Where the car stands and which way it looks, rad (0 is +z, as everywhere). */
export interface Car {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
/** What is worth flying past: its foot, and how high above it one sees it well, metres. */
export interface Sight {
  x: number;
  y: number;
  z: number;
  high: number;
}
/** Of assets/registry and pipeline/assets/specs/landmarks.json: the tallest and the best known. */
export const SIGHTS: Record<string, Sight> = {
  chorsu: { x: -3733, y: -15, z: -1720, high: 62 },
  hazrati: { x: -3310, y: 3, z: -2885, high: 70 },
  humo: { x: -2322, y: 0, z: 372, high: 80 },
  hilton: { x: -2535, y: -12, z: -399, high: 130 },
  magic: { x: -3027, y: -5, z: 904, high: 60 },
  domes: { x: -1066, y: 11, z: 496, high: 55 },
  navoi: { x: -684, y: 6, z: 231, high: 60 },
  temur: { x: 8, y: 0, z: 11, high: 55 },
  minor: { x: -374, y: 17, z: -2686, high: 75 },
  tower: { x: 428, y: 24, z: -3820, high: 190 },
  station: { x: 598, y: -12, z: 2230, high: 55 },
};

/** The sight to pass on the way: the nearest that is far enough to fly from, near enough to be there in time. */
export function sightFor(car: Car, from = 350, to = 2600): Sight | undefined {
  return Object.values(SIGHTS)
    .map((s) => ({ s, far: Math.hypot(s.x - car.x, s.z - car.z) }))
    .filter(({ far }) => far > from && far < to)
    .sort((a, b) => a.far - b.far)[0]?.s;
}

/** One way without a cut. `at` writes where the camera is and what it looks at, `part` 0..1 of the way. */
export interface Take {
  seconds: number;
  at(part: number, eye: THREE.Vector3, aim: THREE.Vector3): void;
}

const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const { smoothstep } = THREE.MathUtils;

/** Places by the car: metres ahead, to its left and up. The middle of the street is to its left. */
function by(car: Car) {
  const [s, c] = [Math.sin(car.yaw), Math.cos(car.yaw)];
  return (ahead: number, left: number, up: number) =>
    point(car.x + s * ahead + c * left, car.y + up, car.z + c * ahead - s * left);
}
/** Its own way in the end, over the middle of the street, where the sky between the trees is open. */
const landing = (at: ReturnType<typeof by>) => [at(-150, 3, 58), at(-62, 3, 20), at(-26, 2, 7), at(-9, 0.5, 4)];

/** Along a line through the places, as fast everywhere; it looks along another, whose places it is given parts for. */
function along(seconds: number, eyes: THREE.Vector3[], aims: [number, THREE.Vector3][]): Take {
  const curve = new THREE.CatmullRomCurve3(eyes, false, 'centripetal');
  curve.arcLengthDivisions = 400;
  return {
    seconds,
    at(part, eye, aim) {
      const p = THREE.MathUtils.clamp(part, 0, 1);
      curve.getPointAt(p, eye);
      let i = 0;
      while (i < aims.length - 2 && aims[i + 1][0] < p) i++;
      aim.copy(aims[i][1]).lerp(aims[i + 1][1], smoothstep(p, aims[i][0], aims[i + 1][0]));
    },
  };
}

/** Over a sight, across the roofs and down the street. */
export function flight(car: Car, sight = sightFor(car)): Take[] {
  const at = by(car);
  const [foot, front] = [at(0, 0, 1), at(12, 0, 1.2)];
  if (!sight)
    return [
      along(
        7,
        [at(-820, 0, 210), at(-480, 0, 140), ...landing(at)],
        [
          [0, at(200, 0, 0)],
          [0.6, foot],
          [1, front],
        ],
      ),
    ];
  const way = point(car.x - sight.x, 0, car.z - sight.z);
  const far = way.length();
  way.normalize();
  const side = point(way.z, 0, -way.x);
  if (side.dot(front.clone().sub(foot)) > 0) side.negate(); // the turn into the street is then the wider one
  const from = (ahead: number, off: number, y: number) =>
    point(sight.x, y, sight.z).addScaledVector(way, ahead).addScaledVector(side, off);
  const top = from(0, 0, sight.y + sight.high * 0.35);
  return [
    along(
      9,
      [
        from(-300, 90, sight.y + sight.high * 1.6),
        from(-60, 105, sight.y + sight.high),
        from(far * 0.55, 60, Math.max(car.y, sight.y) + 92),
        ...landing(at),
      ],
      [
        [0, top],
        [0.12, top],
        [0.42, foot],
        [0.8, foot],
        [1, front],
      ],
    ),
  ];
}

/** Out of the clouds, straight down on the plan of the city, which turns until the street lies as the car stands. */
export function fall(car: Car): Take[] {
  const at = by(car);
  return [
    {
      seconds: 7,
      at(part, eye, aim) {
        const p = THREE.MathUtils.clamp(part, 0, 1);
        // Twice as near after every same part of the time: so a fall feels even.
        const high = 4 * (1100 / 4) ** (1 - smoothstep(p, 0, 1));
        const down = 1 - smoothstep(high, 9, 130);
        const turn = car.yaw + (1 - smoothstep(p, 0, 0.75)) * 1.9;
        const back = THREE.MathUtils.lerp(high * 0.12, 9.5, down);
        // Down over the middle of the street, where no branches are.
        const off = 3 * down * smoothstep(high, 4, 9);
        eye.set(car.x - Math.sin(turn) * back, car.y + high, car.z - Math.cos(turn) * back);
        eye.x += Math.cos(car.yaw) * off;
        eye.z -= Math.sin(car.yaw) * off;
        aim.copy(at(12 * down, 0, 1.2));
      },
    },
  ];
}

/** Three pictures one after another, as in a film: the sight from low down, the roofs in the light, the car. */
export function cuts(car: Car, sight = sightFor(car)): Take[] {
  const at = by(car);
  const last = along(
    3.6,
    [at(17, 3.4, 0.9), at(8, 3, 1), at(0, 3.6, 1.7), at(-6, 2.4, 3), at(-9, 0.5, 4)],
    [
      [0, at(0, 0, 0.8)],
      [0.55, at(1, 0, 0.9)],
      [1, at(12, 0, 1.2)],
    ],
  );
  if (!sight)
    return [
      along(
        2.8,
        [at(-420, 60, 130), at(-300, 30, 90)],
        [
          [0, at(0, 0, 0)],
          [1, at(0, 0, 0)],
        ],
      ),
      last,
    ];
  const from = (turn: number, off: number, high: number) =>
    point(sight.x + Math.sin(turn) * off, sight.y + high, sight.z + Math.cos(turn) * off);
  const turn = Math.atan2(car.x - sight.x, car.z - sight.z) + Math.PI;
  const [head, foot] = [from(0, 0, sight.high * 0.45), at(0, 0, 0)];
  return [
    along(
      2.9,
      [
        from(turn + 0.5, 150, sight.high * 0.35),
        from(turn + 0.2, 145, sight.high * 0.6),
        from(turn - 0.1, 150, sight.high * 0.95),
      ],
      [
        [0, head],
        [1, head],
      ],
    ),
    along(
      2.7,
      [at(-420, 70, 105), at(-250, 40, 66)],
      [
        [0, foot],
        [1, foot],
      ],
    ),
    last,
  ];
}

/** For who has seen it all before: from where the menu's camera stood round the car to its back. */
export function round(car: Car, from: { x: number; y: number; z: number }): Take[] {
  const at = by(car);
  const start = Math.atan2(from.x - car.x, from.z - car.z) - car.yaw;
  // The shorter way round to the back, over the car's left when it stands to the left.
  const way = start < 0 ? -Math.PI - start : Math.PI - start;
  const off = Math.hypot(from.x - car.x, from.z - car.z);
  return [
    {
      seconds: 2.4,
      at(part, eye, aim) {
        const p = smoothstep(part, 0, 1);
        const turn = car.yaw + start + way * p;
        const far = THREE.MathUtils.lerp(off, 8, p);
        const up = THREE.MathUtils.lerp(from.y - car.y, 3.4, p) + Math.sin(p * Math.PI) * 1.4;
        eye.set(car.x + Math.sin(turn) * far, car.y + up, car.z + Math.cos(turn) * far);
        aim.copy(at(12 * p * p, 0, 1));
      },
    },
  ];
}
