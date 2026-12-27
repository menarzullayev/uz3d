// The equestrian statue of Amir Temur: a half-rearing horse and a rider with the right hand raised, on a red granite
// pedestal. Metres, facing +z; the registry's heading turns it towards the west, down Sayilgoh street.
const BRONZE = '#626b53';
const DARK = '#4a5141';
const GRANITE = '#8d4f42';
const STEP = '#9d6253';
const GOLD = '#d9ac45';
/** Height of the pedestal's top: the horse's hooves stand here. */
const DECK = 5;

/** A rounded rectangle in plan, `w` x `d`. */
const rounded = (w, d, r, steps) => {
  const points = [];
  for (const [sx, sz, from] of [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ])
    for (let i = 0; i <= steps; i++) {
      const a = ((from + i / steps) * Math.PI) / 2;
      points.push([sx * (w / 2 - r) + Math.cos(a) * r, sz * (d / 2 - r) + Math.sin(a) * r]);
    }
  return points;
};

export default function temur(k, level) {
  const sides = [16, 8, 6][level];
  const corner = level ? 2 : 6;
  k.prism(rounded(6.4, 9, 1.6, corner), 0, 0.45, STEP);
  k.prism(rounded(4.2, 6.6, 0.5, corner), 0.45, DECK - 0.75, GRANITE);
  k.prism(rounded(4.7, 7.1, 0.6, corner), DECK - 0.3, 0.3, STEP);

  /** A limb or body through points given relative to the deck. */
  const part = (points, radii, colour = BRONZE, round = sides) =>
    k.tube(
      points.map(([x, y, z]) => [x, y + DECK, z]),
      radii,
      round,
      colour,
    );
  const thin = Math.max(3, sides - 6);
  if (level > 1) {
    part(
      [
        [0, 1.9, -1.4],
        [0, 2.5, 1.1],
      ],
      [
        [0.7, 0.75],
        [0.6, 0.7],
      ],
    );
    part(
      [
        [0, 2.6, 1],
        [0, 4, 2.2],
      ],
      [0.4, 0.18],
    );
    for (const x of [-0.45, 0.45]) {
      part(
        [
          [x, 0, -1.2],
          [x, 2, -1.3],
        ],
        [0.14, 0.3],
      );
      part(
        [
          [x * 0.8, 2.2, 1],
          [x * 0.8, 1, 2],
        ],
        [0.26, 0.1],
      );
    }
    part(
      [
        [0, 2.9, -0.2],
        [0, 4.6, -0.2],
      ],
      [0.45, 0.3],
    );
    part(
      [
        [-0.3, 4.2, -0.2],
        [-0.8, 5.4, 0.3],
      ],
      [0.16, 0.1],
    );
    part(
      [
        [0, 4, 2.15],
        [0, 3.45, 2.65],
      ],
      [0.24, 0.1],
    );
    part(
      [
        [0, 4.6, -0.1],
        [0, 5.45, -0.08],
      ],
      [0.22, 0.02],
    );
    return;
  }

  // Horse: the chest is lifted, so the body slopes down to the rump.
  part(
    [
      [0, 1.95, -1.85],
      [0, 2.1, -1.45],
      [0, 2.1, -0.6],
      [0, 2.3, 0.3],
      [0, 2.55, 1],
      [0, 2.7, 1.45],
    ],
    [
      [0.3, 0.4],
      [0.72, 0.8],
      [0.62, 0.68],
      [0.68, 0.78],
      [0.62, 0.74],
      [0.25, 0.35],
    ],
  );
  part(
    [
      [0, 2.55, 0.95],
      [0, 3.25, 1.55],
      [0, 3.85, 1.85],
      [0, 4.1, 2.05],
    ],
    [
      [0.42, 0.62],
      [0.28, 0.45],
      [0.2, 0.3],
      [0.18, 0.22],
    ],
  );
  part(
    [
      [0, 4.15, 1.95],
      [0, 3.95, 2.3],
      [0, 3.55, 2.6],
      [0, 3.4, 2.68],
    ],
    [
      [0.24, 0.28],
      [0.2, 0.22],
      [0.12, 0.14],
      [0.1, 0.1],
    ],
  );
  // Hind legs carry the weight; each front leg is bent in the air.
  for (const x of [-0.45, 0.45]) {
    part(
      [
        [x, 2.15, -1.35],
        [x * 1.1, 1.45, -1.05],
        [x, 0.85, -1.6],
        [x, 0.3, -1.4],
        [x, 0.14, -1.25],
      ],
      [0.36, 0.22, 0.13, 0.1, 0.13],
    );
    part(
      [
        [x, 0.18, -1.27],
        [x, 0, -1.2],
      ],
      [0.13, 0.19],
      DARK,
    );
    const [knee, hoof] =
      x > 0
        ? [
            [1.95, 2.05],
            [1.1, 1.85],
          ]
        : [
            [1.55, 1.9],
            [0.65, 2],
          ];
    part(
      [
        [x * 0.85, 2.3, 1],
        [x * 0.9, knee[0], knee[1]],
        [x * 0.9, hoof[0] + 0.15, hoof[1]],
      ],
      [0.27, 0.14, 0.09],
    );
    part(
      [
        [x * 0.9, hoof[0] + 0.2, hoof[1]],
        [x * 0.9, hoof[0], hoof[1] + 0.05],
      ],
      [0.11, 0.17],
      DARK,
    );
  }
  part(
    [
      [0, 2.35, -1.7],
      [0, 2.65, -2.15],
      [0, 2.2, -2.5],
      [0, 1.3, -2.55],
      [0, 0.75, -2.45],
    ],
    [0.16, 0.26, 0.32, 0.22, 0.04],
    DARK,
  );
  part(
    [
      [0, 4.3, 1.95],
      [0, 4, 1.55],
      [0, 3.45, 1.15],
      [0, 3, 0.85],
    ],
    [
      [0.06, 0.1],
      [0.08, 0.28],
      [0.08, 0.26],
      [0.05, 0.1],
    ],
    DARK,
    thin,
  );

  // Rider.
  part(
    [
      [0, 2.75, -0.25],
      [0, 3.35, -0.25],
      [0, 3.95, -0.18],
      [0, 4.45, -0.12],
      [0, 4.65, -0.1],
    ],
    [
      [0.42, 0.32],
      [0.36, 0.3],
      [0.5, 0.34],
      [0.46, 0.28],
      [0.14, 0.14],
    ],
  );
  part(
    [
      [0, 4.6, -0.1],
      [0, 4.78, -0.07],
      [0, 5.02, -0.07],
      [0, 5.18, -0.08],
    ],
    [0.13, 0.22, 0.23, 0.14],
  );
  // Crown with a point, and the beard.
  part(
    [
      [0, 5.12, -0.08],
      [0, 5.3, -0.08],
      [0, 5.6, -0.08],
    ],
    [0.25, 0.2, 0.01],
    DARK,
  );
  part(
    [
      [0, 4.82, 0.1],
      [0, 4.55, 0.2],
      [0, 4.35, 0.2],
    ],
    [0.15, 0.1, 0.01],
    DARK,
    thin,
  );
  // Right hand raised in greeting, left hand holds the reins.
  part(
    [
      [-0.42, 4.35, -0.14],
      [-0.85, 4.45, 0.15],
      [-0.9, 5, 0.42],
      [-0.88, 5.3, 0.55],
    ],
    [0.2, 0.15, 0.1, 0.07],
  );
  part(
    [
      [-0.88, 5.28, 0.54],
      [-0.87, 5.5, 0.62],
      [-0.86, 5.72, 0.66],
    ],
    [
      [0.07, 0.06],
      [0.14, 0.05],
      [0.08, 0.03],
    ],
  );
  part(
    [
      [0.42, 4.33, -0.14],
      [0.62, 3.75, 0.1],
      [0.35, 3.55, 0.55],
      [0.18, 3.6, 0.72],
    ],
    [0.2, 0.15, 0.1, 0.09],
  );
  for (const x of [-1, 1])
    part(
      [
        [x * 0.25, 2.95, -0.25],
        [x * 0.68, 2.65, 0.35],
        [x * 0.78, 2.05, 0.18],
        [x * 0.8, 1.6, 0.25],
      ],
      [0.26, 0.19, 0.14, 0.11],
    );
  // The cloak streams back from the shoulders.
  part(
    [
      [0, 4.45, -0.38],
      [0, 4.05, -0.8],
      [0, 3.4, -1.3],
      [0, 2.95, -1.85],
    ],
    [
      [0.45, 0.08],
      [0.6, 0.07],
      [0.72, 0.06],
      [0.5, 0.03],
    ],
  );
  part(
    [
      [0, 2.85, -0.2],
      [0, 2.75, -0.25],
    ],
    [
      [0.74, 0.8],
      [0.7, 0.76],
    ],
    DARK,
  ); // saddle cloth
  k.text('AMIR TEMUR', 0.33, GOLD, [0, 3.35, 3.32]);
  if (level > 0) return;
  // The plate as photographed: under the name, the motto in Uzbek, Russian and English. Its Arabic-script line is left
  // out: joined letters cannot be written with these strokes.
  k.text('KUCH ADOLATDADUR', 0.19, GOLD, [0, 2.9, 3.32]);
  k.text('СИЛА В СПРАВЕДЛИВОСТИ', 0.15, GOLD, [0, 2.6, 3.32]);
  k.text('STRENGTH - IN JUSTICE', 0.15, GOLD, [0, 2.32, 3.32]);
  // Ears, reins, scabbard and the trim of the pedestal.
  for (const x of [-0.13, 0.13])
    part(
      [
        [x, 4.28, 1.98],
        [x * 1.3, 4.52, 1.95],
      ],
      [0.07, 0.005],
      BRONZE,
      thin,
    );
  for (const x of [-0.2, 0.2])
    part(
      [
        [x, 3.62, 2.55],
        [x * 1.6, 3.35, 1.6],
        [x * 0.9, 3.6, 0.72],
      ],
      [0.025, 0.025, 0.025],
      DARK,
      4,
    );
  part(
    [
      [0.5, 3.15, -0.1],
      [0.72, 2.4, -0.55],
      [0.82, 1.75, -0.95],
    ],
    [0.07, 0.06, 0.02],
    DARK,
    thin,
  );
  k.prism(rounded(4.4, 6.8, 0.55, corner), 1.2, 0.18, STEP);
  k.prism(rounded(4.4, 6.8, 0.55, corner), DECK - 0.85, 0.18, STEP);
}
