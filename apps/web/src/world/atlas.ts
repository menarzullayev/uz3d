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
  // The gate of a mahalla yard: two leaves in a light frame. The first patch that holds a point wins.
  gate: {
    shade: [
      [[0.49, 0.51, 0, 0.84], 80],
      [[0.1, 0.9, 0, 0.84], 120],
      [[0.04, 0.96, 0, 0.9], 255],
    ],
  },
  // A yard wall from the ground to its top: a darker foot of some 30 cm and a cap.
  yard: {
    shade: [
      [[0, 1, 0, 0.14], 130],
      [[0, 1, 0.92, 1], 120],
      [[0, 1, 0.88, 0.92], 235],
    ],
  },
};

const inside = ([x0, x1, y0, y1]: Box, x: number, y: number, grow = 0) =>
  x >= x0 - grow && x < x1 + grow && y >= y0 - grow && y < y1 + grow;

/** RGBA of every layer, rows from the floor up. Red: shade of the wall; green: glass. */
export function atlas(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(SIZE * SIZE * 4 * FACADES.length);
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
        data.set([red, green, 0, 255], ((layer * SIZE + j) * SIZE + i) * 4);
      }
  });
  return data;
}
