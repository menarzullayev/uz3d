// A choyxona tapchan: a raised wooden platform with rails on three sides, striped silk mattresses round a low table
// with tea. With `roof` it is the so'ri under its own canopy. The open side faces +z.
const WOOD = '#8b5a34';
const DARK = '#5a3822';
const WHITE = '#f4f1e8';
const BLUE = '#24509a';
const BREAD = '#c98f4a';
/** The silk's stripes, side by side. */
const SILK = {
  red: ['#8c1c2b', '#e7b93c', '#8c1c2b', '#f2ead8', '#2c6b4f', '#f2ead8'],
  blue: ['#161b3d', '#b8323a', '#161b3d', '#efe3c6', '#1d6f74', '#efe3c6'],
};

/** A mattress as stripes running front to back of the platform's side it lies on. */
function mattress(k, level, silk, w, d, x, z) {
  const along = w > d;
  const long = along ? w : d;
  const count = level ? 1 : 8;
  for (let i = 0; i < count; i++) {
    const t = -long / 2 + (long / count) * (i + 0.5);
    k.box(along ? w / count : w, 0.09, along ? d : d / count, silk[i % silk.length], [
      along ? x + t : x,
      0.45,
      along ? z : z + t,
    ]);
  }
}

export default function tapchan(k, level, spec) {
  const silk = SILK[spec.cloth ?? 'red'];
  const roofed = Boolean(spec.roof);
  if (level > 1) {
    for (const x of [-0.95, 0.95]) k.box(0.2, 0.33, 2.1, DARK, [x, 0, 0]);
    k.box(2.2, 0.12, 2.2, silk[0], [0, 0.33, 0]);
    k.panel(2.2, 0.5, WOOD, [0, 0.45, -1.05]);
    if (roofed) {
      k.panel(0.1, 1.3, DARK, [0, 0.95, -1.05]);
      k.box(2.5, 0.12, 2.5, WOOD, [0, 2.25, 0]);
    }
    return;
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.14, 0.33, 0.14, DARK, [x, 0, z]);
  k.box(2.2, 0.12, 2.2, WOOD, [0, 0.33, 0]);
  mattress(k, level, silk, 2.1, 0.55, 0, -0.75);
  for (const x of [-0.775, 0.775]) mattress(k, level, silk, 0.55, 1.45, x, 0.3);
  // The rails: posts and a top bar.
  const posts = level ? [-1.05, 1.05] : [-1.05, -0.525, 0, 0.525, 1.05];
  for (const p of posts) k.box(0.07, 0.55, 0.07, DARK, [p, 0.45, -1.05]);
  for (const x of [-1.05, 1.05]) {
    for (const z of level ? [1.05] : [-0.35, 0.35, 1.05]) k.box(0.07, 0.55, 0.07, DARK, [x, 0.45, z]);
    k.box(0.08, 0.07, 2.17, WOOD, [x, 1, 0]);
  }
  k.box(2.17, 0.07, 0.08, WOOD, [0, 1, -1.05]);
  if (!level) {
    // Bolsters against the rail.
    for (const x of [-0.6, 0.6]) k.box(0.7, 0.26, 0.16, silk[1], [x, 0.54, -0.92]);
    for (const x of [-0.93, 0.93]) k.box(0.16, 0.26, 0.7, silk[1], [x, 0.54, 0.3]);
  }
  // The low table and what is on it.
  if (level) k.box(0.9, 0.29, 0.8, DARK, [0, 0.45, 0.1]);
  else {
    for (const x of [-0.35, 0.35]) for (const z of [-0.2, 0.4]) k.box(0.08, 0.24, 0.08, DARK, [x, 0.45, z]);
    k.box(0.95, 0.05, 0.85, WOOD, [0, 0.69, 0.1]);
    k.turned(
      [
        [0, 0],
        [0.08, 0.01],
        [0.13, 0.09],
        [0.09, 0.17],
        [0.04, 0.19],
        [0.05, 0.23],
        [0, 0.24],
      ],
      8,
      WHITE,
      [-0.22, 0.74, 0.2],
    );
    k.cylinder(0.132, 0.132, 0.03, 8, BLUE, [-0.22, 0.815, 0.2]);
    for (const [x, z] of [
      [0.05, 0.3],
      [0.28, 0.32],
      [-0.3, -0.12],
    ])
      k.turned(
        [
          [0, 0],
          [0.035, 0],
          [0.07, 0.06],
        ],
        8,
        WHITE,
        [x, 0.74, z],
      );
    k.cylinder(0.15, 0.17, 0.05, 10, BREAD, [0.02, 0.74, -0.1]);
    k.cylinder(0.2, 0.16, 0.03, 10, BLUE, [0.26, 0.74, 0.02]);
  }
  if (!roofed) return;
  for (const x of [-1.05, 1.05]) for (const z of [-1.05, 1.05]) k.box(0.09, 1.8, 0.09, DARK, [x, 0.45, z]);
  k.box(2.5, 0.12, 2.5, WOOD, [0, 2.25, 0]);
  // A painted valance round the roof.
  for (const [w, d, x, z] of [
    [2.5, 0.04, 0, 1.25],
    [2.5, 0.04, 0, -1.25],
    [0.04, 2.5, 1.25, 0],
    [0.04, 2.5, -1.25, 0],
  ])
    k.box(w, 0.14, d, BLUE, [x, 2.13, z]);
}
