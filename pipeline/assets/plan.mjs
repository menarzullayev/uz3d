// Building plans: [x, z] outlines in metres, as they come from the city's footprints.

/** Positive when the points run counter-clockwise in the x,z plane. */
const area = (points) =>
  points.reduce((sum, [x, z], i) => {
    const [nx, nz] = points[(i + 1) % points.length];
    return sum + x * nz - nx * z;
  }, 0) / 2;

/** Every side of the outline: its middle, length, outward direction and the y rotation that lays a box along it. */
export function sides(points) {
  const turn = Math.sign(area(points)) || 1;
  return points.map(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length];
    const length = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    return {
      from: [ax, az],
      along: [dx, dz],
      length,
      mid: [(ax + bx) / 2, (az + bz) / 2],
      out: [dz * turn, -dx * turn],
      angle: Math.atan2(-dz, dx),
    };
  });
}

/** Sides as one sees them: pieces that run on in one line (turning less than `bend` radians) are one facade. */
export function facades(points, bend = 0.1) {
  const list = sides(points);
  return sides(
    points.filter((_, i) => {
      const [ax, az] = list[(i + list.length - 1) % list.length].along;
      const [bx, bz] = list[i].along;
      return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) > bend;
    }),
  );
}

/** The outline moved `d` metres outwards (inwards when negative), corners kept sharp. */
export function offset(points, d) {
  const list = sides(points);
  return points.map(([x, z], i) => {
    const a = list[(i + list.length - 1) % list.length].out;
    const b = list[i].out;
    // Along the corner's bisector, far enough that both sides move by d (limited for very sharp corners).
    const k = d / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}

/** A point `t` metres along a side and `out` metres off it. */
export const beside = (side, t, out = 0) => [
  side.from[0] + side.along[0] * t + side.out[0] * out,
  side.from[1] + side.along[1] * t + side.out[1] * out,
];
