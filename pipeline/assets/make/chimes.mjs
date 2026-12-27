// Tashkent chimes: two square clock towers of yellow brick with a belfry, at the two places of the city data.
// The hands are not part of the model: the game draws them at the real time (apps/web/src/landmarks/clock.ts), on the
// dials given by `clock` and `towers` in the spec.
const BRICK = '#cda766';
const TRIM = '#e9dcbd';
const DARK = '#3a3029';
const DIAL = '#f4f2ea';
const ROOF = '#8f7a55';

const arch = (w, h) => {
  const points = [
    [-w / 2, 0],
    [w / 2, 0],
  ];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    points.push([(w / 2) * Math.cos(a), h - w / 2 + (w / 2) * Math.sin(a)]);
  }
  return points;
};
const FACES = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2);

export default function chimes(k, level, { towers, clock: CLOCK }) {
  for (const [tx, tz] of towers) {
    const box = (w, y, h, colour) => k.box(w, h, w, colour, [tx, y, tz]);
    // Base with its arcade, shaft, clock storey, belfry and roof.
    box(10, 0, 5.4, BRICK);
    box(10.6, 5.4, 0.6, TRIM);
    box(5, 6, 10.4, BRICK);
    box(5.5, 16.4, 0.5, TRIM);
    box(5.1, 16.9, 2.8, BRICK);
    box(5.8, 19.7, 0.6, TRIM);
    box(4.4, 20.3, 3.6, BRICK);
    box(5.6, 23.9, 0.7, TRIM);
    box(4.6, 24.6, 0.4, ROOF);
    k.cylinder(0.05, 0.08, 4, level ? 4 : 6, DARK, [tx, 25, tz]);
    if (level > 1) continue;
    for (const turn of FACES) {
      const at = (x, y, out) => [
        tx + Math.sin(turn) * out + Math.cos(turn) * x,
        y,
        tz + Math.cos(turn) * out - Math.sin(turn) * x,
      ];
      const face = (shape, colour, x, y, out) => k.face(shape, colour, at(x, y, out), [0, turn, 0]);
      const dial = (r, colour, out) =>
        face(
          Array.from({ length: level ? 8 : 20 }, (_, i) => {
            const a = (i / (level ? 8 : 20)) * Math.PI * 2;
            return [Math.cos(a) * r, Math.sin(a) * r];
          }),
          colour,
          0,
          CLOCK.height,
          out,
        );
      dial(CLOCK.radius + 0.18, DARK, CLOCK.out - 0.055);
      dial(CLOCK.radius, DIAL, CLOCK.out - 0.04);
      face(arch(1.7, 6.4), DARK, 0, 8, 2.515);
      for (const x of [-1.25, 0, 1.25]) face(arch(0.85, 2.6), DARK, x, 20.8, 2.215);
      for (const x of [-3, 0, 3]) face(arch(2, 3.8), DARK, x, 0.4, 5.015);
      if (level) continue;
      // Hour marks, window frames and the dentils under the cornices.
      for (let h = 0; h < 12; h++) {
        const a = (h / 12) * Math.PI * 2;
        face(
          [
            [-0.05, -0.11],
            [0.05, -0.11],
            [0.05, 0.11],
            [-0.05, 0.11],
          ].map(([x, y]) => [
            Math.sin(a) * (CLOCK.radius - 0.2) + x * Math.cos(a) + y * Math.sin(a),
            Math.cos(a) * (CLOCK.radius - 0.2) - x * Math.sin(a) + y * Math.cos(a),
          ]),
          DARK,
          0,
          CLOCK.height,
          CLOCK.out - 0.025,
        );
      }
      for (const x of [-0.4, 0, 0.4])
        face(
          [
            [-0.03, 0],
            [0.03, 0],
            [0.03, 5.4],
            [-0.03, 5.4],
          ],
          TRIM,
          x,
          8,
          2.53,
        );
      for (let x = -2.4; x <= 2.4; x += 0.6) {
        k.box(0.18, 0.3, 0.2, TRIM, at(x, 19.4, 2.62), [0, turn, 0]);
        k.box(0.18, 0.3, 0.2, TRIM, at(x, 23.6, 2.55), [0, turn, 0]);
      }
    }
  }
}
