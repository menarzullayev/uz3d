// Shapes that several monuments share: a seated woman and a stork in flight, drawn with the kit's tubes.

/** `part(points, radii, colour, sides)` in a figure's own frame: origin at `at`, +z forward before the turn. */
function frame(k, [ax, ay, az], turn, scale, sides, colour) {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  return (points, radii, own = colour, round = sides) =>
    k.tube(
      points.map(([x, y, z]) => [ax + (x * cos + z * sin) * scale, ay + y * scale, az + (z * cos - x * sin) * scale]),
      radii.map((r) => (Array.isArray(r) ? r.map((v) => v * scale) : r * scale)),
      round,
      own,
    );
}

/**
 * A seated woman in a long dress and shawl, about 2 m high at scale 1, facing +z. With `child` she holds one in her
 * arms; without, her head is bowed and her hands rest in her lap.
 */
export function seated(k, at, { turn = 0, scale = 1, sides, colour, shade, child }) {
  const part = frame(k, at, turn, scale, sides, colour);
  const bow = child ? 0 : 0.16;
  // Skirt down to the ground, lap forwards, then the back.
  part(
    [
      [0, 0, 0.35],
      [0, 0.4, 0.45],
      [0, 0.72, 0.42],
      [0, 0.8, 0],
    ],
    [
      [0.62, 0.45],
      [0.48, 0.34],
      [0.36, 0.26],
      [0.36, 0.3],
    ],
  );
  part(
    [
      [0, 0.7, -0.05],
      [0, 1.15, -0.08 + bow * 0.3],
      [0, 1.5, -0.04 + bow],
    ],
    [
      [0.34, 0.27],
      [0.28, 0.2],
      [0.24, 0.17],
    ],
  );
  // Head and the shawl that falls over the back.
  part(
    [
      [0, 1.55, bow],
      [0, 1.72, 0.06 + bow],
      [0, 1.92, 0.06 + bow],
    ],
    [0.09, 0.17, 0.05],
  );
  part(
    [
      [0, 1.98, 0.02 + bow],
      [0, 1.78, -0.1 + bow],
      [0, 1.4, -0.22 + bow],
      [0, 0.85, -0.3],
    ],
    [
      [0.08, 0.06],
      [0.22, 0.14],
      [0.34, 0.12],
      [0.4, 0.08],
    ],
    shade,
  );
  for (const x of [-1, 1])
    part(
      [
        [x * 0.28, 1.42, bow],
        [x * 0.36, 1.05, 0.1],
        [x * (child ? 0.08 : 0.06), child ? 1.05 : 0.85, 0.42],
      ],
      [0.1, 0.08, 0.05],
    );
  if (!child) return;
  part(
    [
      [-0.22, 1.12, 0.3],
      [0.05, 1.14, 0.4],
      [0.24, 1.26, 0.36],
    ],
    [0.09, 0.14, 0.09],
    shade,
  );
  part(
    [
      [0.24, 1.26, 0.36],
      [0.32, 1.38, 0.34],
    ],
    [0.09, 0.07],
  );
}

/** A stork with raised wings, about 3 m from wing to wing at scale 1, flying towards +x before the turn. */
export function stork(k, at, { turn = 0, scale = 1, sides, colour }) {
  const part = frame(k, at, turn, scale, sides, colour);
  part(
    [
      [-0.8, 0, 0],
      [0.1, 0.1, 0],
      [0.7, 0.55, 0],
      [1.3, 0.55, 0],
    ],
    [0.06, 0.3, 0.1, 0.03],
  );
  for (const z of [-1, 1])
    part(
      [
        [0, 0.2, z * 0.1],
        [-0.2, 0.75, z * 0.9],
        [-0.55, 1.35, z * 1.5],
      ],
      [
        [0.3, 0.06],
        [0.24, 0.05],
        [0.03, 0.02],
      ],
    );
  part(
    [
      [-0.2, 0, 0],
      [-0.9, -0.5, 0],
    ],
    [0.06, 0.02],
  );
}
