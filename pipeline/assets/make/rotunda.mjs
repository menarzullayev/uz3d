// What the round halls share: a ring gallery on columns with its radial stairs, and the walk data of floor, gallery
// and stairs. One set of numbers gives both what is seen and what is walked on.
// A hall: { sides, wall, floor, gallery: { inner, y }, stair: { from, half }, stairs: [angles], doors: [angles] }.
import * as THREE from 'three';

export const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The point `r` out from the axis at angle `a` (0 towards +z) and `side` metres to its left. */
export const out = (a, r, side = 0) => [Math.sin(a) * r + Math.cos(a) * side, Math.cos(a) * r - Math.sin(a) * side];
export const near = (a, list, within) => list.some((b) => Math.abs(turn(a - b)) < within);

export function rotunda(hall) {
  const { sides, wall, floor, gallery, stair, stairs, doors } = hall;
  const step = (Math.PI * 2) / sides;
  /** The width of one segment of a ring of radius `r`. */
  const width = (r) => 2 * r * Math.sin(Math.PI / sides);
  /** The middle of segment `i`. */
  const middle = (i) => (i + 0.5) * step;

  /** The railing over segment `i`: open where a stair arrives, and only as wide as the stair. */
  const railing = (i) => {
    const r = gallery.inner + 0.1;
    let pieces = [[i * step, (i + 1) * step]];
    for (const s of stairs)
      pieces = pieces.flatMap(([a, b]) =>
        [
          [a, Math.min(b, s - stair.half / r)],
          [Math.max(a, s + stair.half / r), b],
        ].filter(([from, to]) => to - from > 0.001),
      );
    return pieces.map(([a, b]) => ({ a: (a + b) / 2, r, long: (b - a) * r }));
  };

  /** A flat ring, seen from above or from below. */
  const flat = (k, from, to, y, colour, up = true, n = sides) =>
    k.add(new THREE.RingGeometry(from, to, n), colour, [0, y, 0], [up ? -Math.PI / 2 : Math.PI / 2, 0, 0]);

  /** A panel `w` wide on a ring of radius `r`, facing the centre. */
  const panel = (k, a, r, y0, y1, w, colour) => {
    const [x, z] = out(a, r);
    k.add(new THREE.PlaneGeometry(w, y1 - y0), colour, [x, (y0 + y1) / 2, z], [0, a + Math.PI, 0]);
  };

  /** Where the gallery's columns stand: every other seam of the ring, so that a door has one on either hand. */
  const column = (i) => ((i + 1) / sides) * Math.PI * 2;
  /** The gallery floor with its edge, the columns under it and the railing. */
  const drawGallery = (k, colours, thick = 0.28) => {
    flat(k, gallery.inner, wall, gallery.y, colours.floor);
    flat(k, gallery.inner, wall, gallery.y - 0.35, colours.under, false);
    for (let i = 0; i < sides; i++) {
      panel(k, middle(i), gallery.inner, gallery.y - 0.35, gallery.y, width(gallery.inner), colours.edge);
      for (const { a, r, long } of railing(i)) {
        const [x, z] = out(a, r);
        k.box(long, 0.09, 0.09, colours.rail, [x, gallery.y + 1.05, z], [0, a, 0]);
        for (const side of [0.05 - long / 2, long / 2 - 0.05]) {
          const [px, pz] = out(a, r, side);
          k.box(0.07, 1.05, 0.07, colours.rail, [px, gallery.y, pz], [0, a, 0]);
        }
      }
      if (i % 2 === 0) {
        const [x, z] = out(column(i), gallery.inner + 0.45);
        k.cylinder(thick, thick, gallery.y - 0.35 - floor, 8, colours.column, [x, floor, z]);
      }
    }
  };

  /** The stairs, radial, with solid steps and a balustrade. */
  const drawStairs = (k, [even, odd], rail, steps = 26) => {
    const run = (gallery.inner - stair.from) / steps;
    for (const a of stairs) {
      for (let i = 0; i < steps; i++) {
        const [x, z] = out(a, stair.from + run * (i + 0.5));
        const high = ((gallery.y - floor) * (i + 1)) / steps;
        k.box(stair.half * 2, high, run, i % 2 ? odd : even, [x, floor, z], [0, a, 0]);
      }
      for (const side of [-stair.half, stair.half]) {
        const foot = out(a, stair.from, side);
        const head = out(a, gallery.inner, side);
        const points = [
          [foot[0], floor + 1, foot[1]],
          [head[0], gallery.y + 1, head[1]],
        ];
        k.tube(points, [0.07, 0.07], 4, rail);
        for (const [x, y, z] of points) k.box(0.1, y - floor, 0.1, rail, [x, floor, z]);
      }
    }
  };

  /**
   * The walk data in city metres: `decks` are floor and stair triangles, `walls` closed outlines that stop feet
   * between the two heights `y`. `furnish` adds the walls of what the hall holds.
   */
  const walkData = (spec, { top, street, inside, thick = 0.55 }, furnish) => {
    const round = (n) => Math.round(n * 100) / 100 + 0; // -0 would not survive the file
    const world = ([x, z]) => [round(spec.at[0] + x), round(spec.at[1] + z)];
    const level = (y) => round(spec.ground + y);
    const decks = [];
    const triangle = (a, b, c) => {
      for (const [point, y] of [a, b, c]) {
        const [x, z] = world(point);
        decks.push(x, level(y), z);
      }
    };
    const quad = (a, b, c, d) => {
      triangle(a, b, c);
      triangle(a, c, d);
    };
    const rim = (i, r) => out(i * step, r);
    for (let i = 0; i < sides; i++) {
      triangle([[0, 0], floor], [rim(i, wall), floor], [rim(i + 1, wall), floor]);
      quad(
        [rim(i, gallery.inner), gallery.y],
        [rim(i, wall), gallery.y],
        [rim(i + 1, wall), gallery.y],
        [rim(i + 1, gallery.inner), gallery.y],
      );
    }
    const { from, half } = stair;
    for (const a of stairs)
      quad(
        [out(a, from, -half), floor],
        [out(a, from, half), floor],
        [out(a, gallery.inner + 0.1, half), gallery.y],
        [out(a, gallery.inner + 0.1, -half), gallery.y],
      );

    const walls = [];
    const fence = ([low, high], corners) =>
      walls.push({ y: [level(low), level(high)], outline: corners.flatMap(world) });
    /** A box turned to angle `a`, `r` out from the axis. */
    const block = (band, a, r, long, deep) =>
      fence(band, [
        out(a, r - deep / 2, -long / 2),
        out(a, r - deep / 2, long / 2),
        out(a, r + deep / 2, long / 2),
        out(a, r + deep / 2, -long / 2),
      ]);
    /** A round thing around the axis. */
    const post = (band, radius, n = 16) =>
      fence(
        band,
        Array.from({ length: n }, (_, i) => out((i / n) * Math.PI * 2, radius)),
      );
    const bands = {
      ground: [floor - 0.5, floor + 2.5],
      upper: [gallery.y - 0.5, gallery.y + 2.5],
      both: [floor - 0.5, gallery.y + 2.5],
    };
    for (let i = 0; i < sides; i++) {
      const a = middle(i);
      block(bands.both, a, wall * Math.cos(Math.PI / sides) - 0.05, width(wall) + 0.1, 0.1);
      for (const piece of railing(i)) block(bands.upper, piece.a, piece.r, piece.long + 0.05, 0.1);
      if (i % 2 === 0) block(bands.ground, column(i), gallery.inner + 0.45, thick, thick);
    }
    for (const a of stairs) {
      for (const side of [-half, half])
        fence(bands.both, [
          out(a, from, side - 0.05),
          out(a, from, side + 0.05),
          out(a, gallery.inner, side + 0.05),
          out(a, gallery.inner, side - 0.05),
        ]);
      // Nobody walks under the stair from behind.
      block(bands.ground, a, gallery.inner, half * 2, 0.1);
    }
    furnish({ block, post, bands });

    return {
      // The inside is drawn while the camera is below this height and near the floor plan.
      top: level(top),
      doors: doors.map((a) => {
        const [x, z] = world(out(a, street));
        const [ix, iz] = world(out(a, inside));
        return {
          street: { x, z, yaw: round(turn(a)) },
          inside: { x: ix, y: level(floor), z: iz, yaw: round(turn(a + Math.PI)) },
        };
      }),
      decks,
      walls,
    };
  };

  return { width, middle, railing, flat, panel, column, drawGallery, drawStairs, walkData };
}
