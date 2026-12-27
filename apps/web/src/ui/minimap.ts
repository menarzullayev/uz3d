// The small map: the streets are painted once into a picture, which is then turned so that forward is up.
// Places are metres on the ground, x and z; the car looks towards (sin yaw, cos yaw).

type Street = { p: number[]; width: number };
type Point = readonly [number, number];

/** How many metres the map shows from edge to edge. */
const ACROSS = 260;

/** From metres away from the car to pixels away from the middle of a map that has forward at the top. */
export function toMap(dx: number, dz: number, yaw: number, scale: number): [number, number] {
  const turn = yaw - Math.PI;
  return [(dx * Math.cos(turn) - dz * Math.sin(turn)) * scale, (dx * Math.sin(turn) + dz * Math.cos(turn)) * scale];
}

/** A place beyond the map stays on its edge, in its direction. */
export function toEdge([x, y]: Point, half: number): [number, number] {
  const out = Math.max(Math.abs(x), Math.abs(y)) / half;
  return out > 1 ? [x / out, y / out] : [x, y];
}

/** The whole city painted once: the small map turns it, the big one shows it north up. */
export type City = ReturnType<typeof paint>;

function paint(streets: Street[]) {
  let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { p } of streets)
    for (let i = 0; i < p.length; i += 2) {
      minX = Math.min(minX, p[i]);
      maxX = Math.max(maxX, p[i]);
      minZ = Math.min(minZ, p[i + 1]);
      maxZ = Math.max(maxZ, p[i + 1]);
    }
  // shortcut: one picture of the whole 4 km prototype (at most 2048 px); paint per tile when the city comes in tiles
  const scale = Math.min(0.5, 2048 / Math.max(maxX - minX, maxZ - minZ, 1));
  const picture = document.createElement('canvas');
  picture.width = Math.ceil((maxX - minX) * scale) || 1;
  picture.height = Math.ceil((maxZ - minZ) * scale) || 1;
  const g = picture.getContext('2d')!;
  g.strokeStyle = '#f6f8fb';
  g.lineCap = g.lineJoin = 'round';
  for (const { p, width } of streets) {
    g.lineWidth = Math.max(1.5, width * scale);
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo((p[i] - minX) * scale, (p[i + 1] - minZ) * scale);
    g.stroke();
  }
  return { picture, scale, minX, minZ };
}

export function startMap(canvas: HTMLCanvasElement, streets: Street[]) {
  const city = paint(streets);
  const g = canvas.getContext('2d')!;
  // two marks that do not disturb each other: the job's (amber circle) and the player's own (turquoise diamond)
  const job: { target?: Point; route: readonly number[] } = { route: [] };
  const own: typeof job = { route: [] };
  return {
    city,
    show(target?: Point, route: readonly number[] = []) {
      job.target = target;
      job.route = route;
    },
    mark(target?: Point, route: readonly number[] = []) {
      own.target = target;
      own.route = route;
    },
    draw(x: number, z: number, yaw: number) {
      const size = canvas.clientWidth;
      if (!size) return;
      const dense = Math.min(devicePixelRatio, 2);
      const pixels = Math.round(size * dense);
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      const zoom = size / ACROSS;
      const at = (px: number, pz: number) => toMap(px - x, pz - z, yaw, zoom);
      g.setTransform(dense, 0, 0, dense, 0, 0);
      g.clearRect(0, 0, size, size);
      g.translate(size / 2, size / 2);
      g.save();
      g.rotate(yaw - Math.PI);
      g.scale(zoom / city.scale, zoom / city.scale);
      g.drawImage(city.picture, -(x - city.minX) * city.scale, -(z - city.minZ) * city.scale);
      g.restore();
      // the job is drawn last, over the player's own mark
      for (const [{ target, route }, colour, sides] of [
        [own, '#2fd4c4', 4],
        [job, '#ffb100', 0],
      ] as const) {
        if (route.length) {
          g.beginPath();
          for (let i = 0; i < route.length; i += 2) g.lineTo(...at(route[i], route[i + 1]));
          g.strokeStyle = colour;
          g.lineWidth = 3;
          g.stroke();
        }
        if (!target) continue;
        const [tx, ty] = toEdge(at(target[0], target[1]), size / 2 - 8);
        g.beginPath();
        if (sides) {
          g.moveTo(tx, ty - 8);
          g.lineTo(tx + 8, ty);
          g.lineTo(tx, ty + 8);
          g.lineTo(tx - 8, ty);
          g.closePath();
        } else g.arc(tx, ty, 6, 0, Math.PI * 2);
        g.fillStyle = colour;
        g.strokeStyle = '#0d1b36';
        g.lineWidth = 2;
        g.fill();
        g.stroke();
      }
      g.beginPath();
      g.moveTo(0, -8);
      g.lineTo(6, 7);
      g.lineTo(0, 3);
      g.lineTo(-6, 7);
      g.closePath();
      g.fillStyle = '#b3213a';
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.fill();
      g.stroke();
    },
  };
}
