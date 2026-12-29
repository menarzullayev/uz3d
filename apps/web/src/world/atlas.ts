// The one texture of all facades, painted in code: a layer per kind of building, each one bay wide and one floor high.

/** The layer a wall samples is its index here; pipeline/city writes it per vertex as `_FACADE`. */
export const FACADES = [
  'plain',
  'house',
  'khrushchevka',
  'panel',
  'tower',
  'office',
  'shop',
  'industrial',
  'public',
  'worship',
  'garage',
  'gate',
  'yard',
] as const;
export const SIZE = 128;
/** The red channel at which a wall keeps its own colour; brighter for frames, darker for seams. */
export const PLAIN = 200;

type Box = [x0: number, x1: number, y0: number, y1: number];
interface Facade {
  glass?: Box[];
  /** Flat patches of another shade: seams, signs, doors. */
  shade?: [Box, number][];
  /** Upright frame bars through the glass, at these places. */
  bars?: number[];
}

type Patch = [Box, number];
/** A raised frame round a panel of a gate's leaf. */
const raised = (x0: number, x1: number, y0: number, y1: number, w = 0.018): Patch[] => [
  [[x0, x1, y0, y0 + w], 240],
  [[x0, x1, y1 - w, y1], 240],
  [[x0, x0 + w, y0, y1], 240],
  [[x1 - w, x1, y0, y1], 240],
];
/** A diamond in flat strips, `size` half as wide: the medallion of a leaf and its heart. */
const diamond = (x: number, y: number, size: number, shade: number): Patch[] =>
  [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => {
    const [half, step] = [size * (1 - Math.abs(i) / 5), size * 0.3];
    return [[x - half, x + half, y + (i - 0.5) * step, y + (i + 0.5) * step], shade];
  });
/** One leaf: a tall panel with its medallion above a low one. */
const leaf = (x0: number, x1: number): Patch[] => [
  ...diamond((x0 + x1) / 2, 0.55, 0.045, 115),
  ...diamond((x0 + x1) / 2, 0.55, 0.1, 240),
  ...raised(x0 + 0.05, x1 - 0.05, 0.34, 0.76),
  ...raised(x0 + 0.05, x1 - 0.05, 0.07, 0.24),
  [[x0, x1, 0, 0.82], 115],
];
/** A brick post with its joints. */
const post = (x0: number, x1: number): Patch[] => [
  ...Array.from({ length: 10 }, (_, i): Patch => [[x0, x1, 0.08 * i + 0.07, 0.08 * i + 0.085], 225]),
  [[x0, x1, 0, 0.88], 160],
];

const DRAWN: Record<(typeof FACADES)[number], Facade> = {
  plain: {},
  house: { glass: [[0.32, 0.68, 0.32, 0.72]], bars: [0.5] },
  khrushchevka: { glass: [[0.22, 0.78, 0.3, 0.78]], bars: [0.5], shade: [[[0, 1, 0, 0.06], 170]] },
  panel: {
    glass: [[0.2, 0.8, 0.28, 0.8]],
    bars: [0.5],
    shade: [
      [[0, 0.02, 0, 1], 150],
      [[0.98, 1, 0, 1], 150],
      [[0, 1, 0, 0.03], 150],
    ],
  },
  tower: { glass: [[0.04, 0.96, 0.06, 0.96]], bars: [0.5] },
  office: { glass: [[0.03, 0.97, 0.35, 0.82]], bars: [0.34, 0.66] },
  shop: { glass: [[0.08, 0.92, 0.05, 0.72]], bars: [0.5], shade: [[[0, 1, 0.8, 0.95], 255]] },
  industrial: { glass: [[0.25, 0.75, 0.62, 0.85]] },
  public: {
    glass: [
      [0.14, 0.42, 0.22, 0.8],
      [0.58, 0.86, 0.22, 0.8],
    ],
  },
  worship: { glass: [[0.4, 0.6, 0.2, 0.7]] },
  garage: { shade: [[[0.1, 0.9, 0, 0.75], 130]] },
  // The gate of a mahalla yard: two panelled leaves between brick posts, under a tin roof. The first patch that
  // holds a point wins.
  gate: {
    shade: [
      // The knobs and the seam between the leaves.
      [[0.45, 0.475, 0.28, 0.31], 255],
      [[0.525, 0.55, 0.28, 0.31], 255],
      [[0.49, 0.51, 0, 0.82], 75],
      ...leaf(0.11, 0.49),
      ...leaf(0.51, 0.89),
      ...post(0.01, 0.09),
      ...post(0.91, 0.99),
      // The lintel, and the roof with its ridge.
      [[0.09, 0.91, 0, 0.88], 255],
      [[0, 1, 0.945, 0.965], 235],
      [[0, 1, 0.88, 0.945], 95],
    ],
  },
  // A yard wall from the ground to its top: a darker foot of some 30 cm and a cap.
  yard: {
    shade: [
      [[0, 1, 0, 0.14], 112],
      [[0, 1, 0.92, 1], 120],
      [[0, 1, 0.88, 0.92], 235],
    ],
  },
};

const inside = ([x0, x1, y0, y1]: Box, x: number, y: number, grow = 0) =>
  x >= x0 - grow && x < x1 + grow && y >= y0 - grow && y < y1 + grow;

/**
 * Stones and blotches for the walls, which repeat both ways: what the blue and the alpha of the plain layer hold. The
 * same on every machine.
 */
function roughness(): [number, number][] {
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lattice = (cells: number) => {
    const values = Array.from({ length: cells * cells }, random);
    return (x: number, y: number) => {
      const [i, j] = [Math.floor(x * cells), Math.floor(y * cells)];
      const [f, g] = [x * cells - i, y * cells - j].map((t) => t * t * (3 - 2 * t));
      const of = (a: number, b: number) => values[(b % cells) * cells + (a % cells)];
      return (of(i, j) * (1 - f) + of(i + 1, j) * f) * (1 - g) + (of(i, j + 1) * (1 - f) + of(i + 1, j + 1) * f) * g;
    };
  };
  const [broad, small] = [lattice(5), lattice(19)];
  return Array.from({ length: SIZE * SIZE }, (_, k) => {
    const [x, y] = [(k % SIZE) / SIZE, Math.floor(k / SIZE) / SIZE];
    return [64 + random() * 128, 255 * (0.65 * broad(x, y) + 0.35 * small(x, y))];
  });
}

/** RGBA of every layer, rows from the floor up. Red: shade of the wall; green: glass. */
export function atlas(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(SIZE * SIZE * 4 * FACADES.length);
  const rough = roughness();
  FACADES.forEach((name, layer) => {
    const { glass = [], shade = [], bars = [] } = DRAWN[name];
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const [x, y] = [(i + 0.5) / SIZE, (j + 0.5) / SIZE];
        let red = shade.find(([box]) => inside(box, x, y))?.[1] ?? PLAIN;
        let green = 0;
        if (glass.some((box) => inside(box, x, y))) {
          if (bars.some((b) => Math.abs(x - b) < 0.02)) red = 255;
          else green = 255;
        } else if (glass.some((box) => inside(box, x, y, 0.035))) red = 255;
        const [blue, alpha] = layer === 0 ? rough[j * SIZE + i] : [0, 255];
        data.set([red, green, blue, alpha], ((layer * SIZE + j) * SIZE + i) * 4);
      }
  });
  return data;
}
