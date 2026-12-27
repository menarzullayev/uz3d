// A charging point for electric cars: the pillar with its screen and cable, the sign, and the marked bay in front.
const WHITE = '#f0f2f3';
const GREEN = '#2f9a5f';
const DARK = '#23282d';
const SCREEN = '#1b3550';
const METAL = '#8d949b';

export default function ev(k, level) {
  k.box(0.5, 1.5, 0.3, WHITE);
  k.box(0.54, 0.22, 0.34, GREEN, [0, 1.5, 0]);
  k.box(0.32, 0.24, 0.02, SCREEN, [0, 1.12, 0.16]);
  k.box(0.07, 2.3, 0.07, METAL, [0.75, 0, 0]);
  k.box(0.5, 0.5, 0.05, GREEN, [0.75, 2.3, 0]);
  if (level) return;
  // A bolt on the sign, from both sides.
  const bolt = [
    [0.04, 0.18],
    [-0.1, -0.02],
    [-0.01, -0.02],
    [-0.04, -0.18],
    [0.1, 0.02],
    [0.01, 0.02],
  ];
  k.face(bolt, WHITE, [0.75, 2.55, 0.033]);
  k.face(bolt, WHITE, [0.75, 2.55, -0.033], [0, Math.PI, 0]);
  k.tube(
    [
      [-0.25, 1.05, 0],
      [-0.42, 0.85, 0.08],
      [-0.44, 0.45, 0.16],
      [-0.34, 0.3, 0.2],
      [-0.27, 0.55, 0.19],
      [-0.27, 0.9, 0.18],
    ],
    [0.022, 0.022, 0.022, 0.022, 0.022, 0.022],
    8,
    DARK,
  );
  k.box(0.09, 0.16, 0.12, DARK, [-0.29, 0.86, 0.14]);
  k.box(0.56, 0.08, 0.36, DARK);
  // The bay: its lines lie on the ground in front.
  for (const x of [-1.2, 1.2]) k.box(0.1, 0.012, 4.6, GREEN, [x, 0, 2.75]);
  k.box(2.5, 0.012, 0.1, GREEN, [0, 0, 5.1]);
}
