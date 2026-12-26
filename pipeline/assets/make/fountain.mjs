// Square fountain, 5 m across: eight-sided granite basin, water, a stem with two bowls.
const STONE = '#c9c2b4';
const DARK = '#9b948a';
const WATER = '#4fa3c4';
const SPRAY = '#dff3fa';

export default function fountain(k, level) {
  const sides = level ? 8 : 16;
  if (level > 1) {
    k.cylinder(2.5, 2.5, 0.55, 8, STONE);
    k.cylinder(2.2, 2.2, 0.04, 8, WATER, [0, 0.55, 0]);
    k.cylinder(0.2, 0.3, 1.9, 4, DARK, [0, 0.55, 0]);
    k.cylinder(0.9, 0.3, 0.25, 6, STONE, [0, 1.6, 0]);
    return;
  }
  // Basin wall as a turned profile, so that the water lies inside it.
  k.turned(
    [
      [2.5, 0],
      [2.5, 0.5],
      [2.62, 0.55],
      [2.62, 0.68],
      [2.3, 0.68],
      [2.25, 0.2],
    ],
    sides,
    STONE,
  );
  k.cylinder(2.28, 2.28, 0.5, sides, WATER);
  k.turned(
    [
      [0.55, 0.4],
      [0.3, 0.7],
      [0.22, 1.5],
      [0.34, 1.62],
      [1.15, 1.86],
      [1.2, 1.98],
      [1.02, 1.95],
      [0.16, 1.82],
      [0.13, 2.55],
      [0.24, 2.62],
      [0.62, 2.78],
      [0.64, 2.86],
      [0.52, 2.84],
      [0.08, 2.76],
      [0.06, 3.05],
      [0, 3.1],
    ],
    sides,
    DARK,
  );
  k.cylinder(1.02, 1.02, 0.03, sides, WATER, [0, 1.92, 0]);
  if (level > 0) return;
  k.cylinder(0.52, 0.52, 0.03, sides, WATER, [0, 2.82, 0]);
  k.cylinder(0.015, 0.09, 0.7, 8, SPRAY, [0, 3.05, 0]);
  // Eight streams from the lower bowl into the basin: thin arcs, each in its own vertical plane.
  const arc = [
    [1.18, 1.96],
    [1.45, 1.86],
    [1.65, 1.55],
    [1.8, 1.05],
    [1.9, 0.48],
  ];
  const stream = [...arc.map(([r, y]) => [r, y + 0.03]), ...arc.map(([r, y]) => [r - 0.03, y - 0.02]).reverse()];
  for (let i = 0; i < 8; i++) k.slab(stream, 0.04, SPRAY, [0, 0, 0], [0, (-i * Math.PI) / 4, 0]);
}
