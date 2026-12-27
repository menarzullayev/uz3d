// Bodies of the street dog and the cat, made by rule: soft tubes drawn through rings, from rump to nose and hip to
// paw. A few hundred triangles near, about a hundred far off. Fur is white here: each animal's own colour tints it.
import * as THREE from 'three';

/** What a vertex does in the shader of animals.ts. */
export const PART = { body: 0, leg: 1, other: 2, head: 3, wing: 4 };

const FUR = 0xdcdcdc;
const PALE = 0xffffff; // chest and belly
const DARK = 0x1c1712; // nose and eyes

/** A cross-section: its middle (y up, z forward), then half its width and half its height. */
type Ring = readonly [x: number, y: number, z: number, rx: number, ry: number];
interface Tube {
  rings: readonly Ring[];
  /** Sides near, and far off. */
  sides: readonly [number, number];
  /** Which rings are left far off; without it the whole tube is not there. */
  far?: readonly number[];
  part?: number;
  colour?: number;
  /** A leg swings about its hip: how far forward that is. */
  pivot?: number;
  /** A paler underside. */
  pale?: boolean;
  /** Ends that are inside another tube and need no lid: the first, the last. */
  open?: readonly [boolean, boolean];
}

/** A leg: hip, stifle or elbow, knee or hock, ankle, paw. */
function legs(x: number, front: readonly Ring[], hind: readonly Ring[]): Tube[] {
  return [front, hind].flatMap((rings, end) =>
    [-1, 1].map((side) => ({
      rings: rings.map(([w, y, z, rx, ry]) => [side * (x + w), y, z, rx, ry] as const),
      sides: [5, 3] as const,
      far: [0, 4],
      pivot: rings[0][2],
      // Opposite corners step together.
      part: side > 0 === (end === 0) ? PART.leg : PART.other,
      open: [true, false] as const,
    })),
  );
}

/** Lean and sand-coloured, its tail curled over its back. */
const DOG: Tube[] = [
  {
    rings: [
      [0, 0.43, -0.33, 0.02, 0.025],
      [0, 0.43, -0.28, 0.08, 0.095],
      [0, 0.44, -0.15, 0.072, 0.082],
      [0, 0.445, -0.02, 0.066, 0.078],
      [0, 0.415, 0.12, 0.1, 0.135],
      [0, 0.42, 0.22, 0.09, 0.122],
      [0, 0.45, 0.3, 0.035, 0.05],
    ],
    sides: [8, 4],
    far: [0, 2, 4, 6],
    pale: true,
  },
  {
    rings: [
      [0, 0.45, 0.2, 0.068, 0.082],
      [0, 0.55, 0.3, 0.046, 0.056],
      [0, 0.625, 0.345, 0.042, 0.048],
    ],
    sides: [6, 3],
    far: [0, 2],
    pale: true,
    open: [true, true],
  },
  {
    rings: [
      [0, 0.63, 0.3, 0.015, 0.015],
      [0, 0.65, 0.345, 0.064, 0.062],
      [0, 0.645, 0.41, 0.055, 0.052],
      [0, 0.62, 0.455, 0.032, 0.03],
      [0, 0.61, 0.53, 0.022, 0.021],
    ],
    sides: [7, 4],
    far: [0, 1, 4],
    part: PART.head,
  },
  {
    rings: [
      [0, 0.615, 0.525, 0.021, 0.019],
      [0, 0.617, 0.55, 0.011, 0.01],
    ],
    sides: [4, 3],
    part: PART.head,
    colour: DARK,
    open: [true, false],
  },
  // Ears that stand and fold forward at the tip, and eyes.
  ...[-1, 1].flatMap((side): Tube[] => [
    {
      rings: [
        [side * 0.038, 0.69, 0.358, 0.018, 0.034],
        [side * 0.056, 0.748, 0.356, 0.011, 0.024],
        [side * 0.066, 0.757, 0.4, 0.004, 0.004],
      ],
      sides: [3, 3],
      part: PART.head,
      colour: 0xb4b4b4,
      open: [true, false],
    },
    {
      rings: [
        [side * 0.036, 0.668, 0.415, 0.01, 0.01],
        [side * 0.04, 0.668, 0.435, 0.004, 0.004],
      ],
      sides: [3, 3],
      part: PART.head,
      colour: DARK,
      open: [true, false],
    },
  ]),
  {
    rings: [
      [0, 0.46, -0.3, 0.034, 0.034],
      [0, 0.56, -0.375, 0.03, 0.03],
      [0, 0.65, -0.345, 0.026, 0.026],
      [0, 0.675, -0.255, 0.02, 0.02],
      [0, 0.62, -0.2, 0.007, 0.007],
    ],
    sides: [5, 3],
    far: [0, 2, 4],
    open: [true, false],
  },
  ...legs(
    0,
    [
      [0.062, 0.4, 0.17, 0.038, 0.055],
      [0.062, 0.29, 0.162, 0.027, 0.035],
      [0.062, 0.19, 0.17, 0.02, 0.023],
      [0.062, 0.06, 0.172, 0.017, 0.019],
      [0.062, 0.018, 0.19, 0.024, 0.018],
    ],
    [
      [0.068, 0.42, -0.22, 0.042, 0.07],
      [0.068, 0.29, -0.18, 0.029, 0.042],
      [0.068, 0.19, -0.245, 0.021, 0.025],
      [0.068, 0.06, -0.232, 0.017, 0.019],
      [0.068, 0.018, -0.212, 0.024, 0.018],
    ],
  ),
];

/** Small, its back arched a little, its tail up. */
const CAT: Tube[] = [
  {
    rings: [
      [0, 0.215, -0.17, 0.012, 0.015],
      [0, 0.22, -0.14, 0.055, 0.064],
      [0, 0.23, -0.05, 0.05, 0.056],
      [0, 0.212, 0.06, 0.06, 0.07],
      [0, 0.215, 0.12, 0.052, 0.062],
      [0, 0.23, 0.16, 0.02, 0.028],
    ],
    sides: [8, 4],
    far: [0, 1, 3, 5],
    pale: true,
  },
  {
    rings: [
      [0, 0.232, 0.1, 0.042, 0.048],
      [0, 0.285, 0.165, 0.034, 0.038],
    ],
    sides: [6, 3],
    far: [0, 1],
    pale: true,
    open: [true, true],
  },
  {
    rings: [
      [0, 0.3, 0.13, 0.012, 0.012],
      [0, 0.305, 0.17, 0.056, 0.052],
      [0, 0.3, 0.215, 0.052, 0.045],
      [0, 0.287, 0.242, 0.028, 0.022],
      [0, 0.284, 0.256, 0.012, 0.01],
    ],
    sides: [7, 4],
    far: [0, 1, 4],
    part: PART.head,
  },
  {
    rings: [
      [0, 0.292, 0.253, 0.009, 0.007],
      [0, 0.292, 0.264, 0.004, 0.003],
    ],
    sides: [3, 3],
    part: PART.head,
    colour: DARK,
    open: [true, false],
  },
  ...[-1, 1].flatMap((side): Tube[] => [
    {
      rings: [
        [side * 0.03, 0.34, 0.172, 0.019, 0.022],
        [side * 0.043, 0.392, 0.17, 0.002, 0.002],
      ],
      sides: [3, 3],
      far: [0, 1],
      part: PART.head,
      colour: 0xb4b4b4,
      open: [true, false],
    },
    {
      rings: [
        [side * 0.025, 0.318, 0.208, 0.01, 0.01],
        [side * 0.027, 0.318, 0.227, 0.004, 0.004],
      ],
      sides: [3, 3],
      part: PART.head,
      colour: DARK,
      open: [true, false],
    },
  ]),
  {
    rings: [
      [0, 0.24, -0.155, 0.02, 0.02],
      [0, 0.31, -0.21, 0.018, 0.018],
      [0, 0.4, -0.222, 0.017, 0.017],
      [0, 0.47, -0.2, 0.015, 0.015],
      [0, 0.497, -0.148, 0.007, 0.007],
    ],
    sides: [5, 3],
    far: [0, 2, 4],
    open: [true, false],
  },
  ...legs(
    0,
    [
      [0.035, 0.2, 0.09, 0.023, 0.032],
      [0.035, 0.14, 0.086, 0.015, 0.019],
      [0.035, 0.094, 0.09, 0.012, 0.013],
      [0.035, 0.03, 0.091, 0.011, 0.012],
      [0.035, 0.011, 0.102, 0.015, 0.011],
    ],
    [
      [0.04, 0.215, -0.11, 0.027, 0.045],
      [0.04, 0.145, -0.09, 0.018, 0.028],
      [0.04, 0.094, -0.127, 0.012, 0.014],
      [0.04, 0.03, -0.12, 0.011, 0.012],
      [0.04, 0.011, -0.105, 0.015, 0.011],
    ],
  ),
];

export function beast(kind: 'cat' | 'dog', far: boolean): THREE.BufferGeometry {
  const position: number[] = [];
  const colours: number[] = [];
  const parts: number[] = [];
  const pivots: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const across = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3();

  for (const tube of kind === 'cat' ? CAT : DOG) {
    if (far && !tube.far) continue;
    const rings = far ? tube.far!.map((i) => tube.rings[i]) : tube.rings;
    const sides = tube.sides[far ? 1 : 0];
    const first = parts.length;
    const vertex = (x: number, y: number, z: number, colour = tube.colour ?? FUR) => {
      position.push(x, y, z);
      c.setHex(colour);
      colours.push(c.r, c.g, c.b);
      parts.push(tube.part ?? PART.body);
      pivots.push(tube.pivot ?? 0);
      return parts.length - 1;
    };
    rings.forEach(([x, y, z, rx, ry], i) => {
      const [a, b] = [rings[Math.max(i - 1, 0)], rings[Math.min(i + 1, rings.length - 1)]];
      // At right angles to the way the tube runs: up for a body, forward for a leg.
      up.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
        .cross(across)
        .normalize();
      for (let j = 0; j < sides; j++) {
        const turn = (2 * Math.PI * j) / sides;
        const [w, h] = [Math.cos(turn) * rx, Math.sin(turn) * ry];
        vertex(x + w, y + up.y * h, z + up.z * h, tube.pale && Math.sin(turn) < -0.6 ? PALE : undefined);
      }
    });
    for (let i = 0; i + 1 < rings.length; i++)
      for (let j = 0; j < sides; j++) {
        const [a, b] = [first + i * sides + j, first + i * sides + ((j + 1) % sides)];
        index.push(a, b, a + sides, b, b + sides, a + sides);
      }
    for (const end of [0, 1]) {
      if (tube.open?.[end]) continue;
      const ring = end ? rings.length - 1 : 0;
      const middle = vertex(rings[ring][0], rings[ring][1], rings[ring][2]);
      for (let j = 0; j < sides; j++) {
        const [a, b] = [first + ring * sides + j, first + ring * sides + ((j + 1) % sides)];
        index.push(middle, end ? a : b, end ? b : a);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(parts, 1));
  g.setAttribute('pivot', new THREE.Float32BufferAttribute(pivots, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
