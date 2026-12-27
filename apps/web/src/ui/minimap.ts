// The small map: streets painted into pictures (one of the whole prototype, one for each near tile of the city), which
// are then turned so that forward is up.
// Places are metres on the ground, x and z; the car looks towards (sin yaw, cos yaw).
import type { Bounds, Street } from './roads.ts';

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

/** The city's hour (0 to 24) as a clock shows it. */
export function clockText(hour: number): string {
  const minutes = Math.floor(hour * 60 + 1e-6) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export interface Picture {
  picture: HTMLCanvasElement;
  /** Pixels for a metre, and the place of the picture's top left corner. */
  scale: number;
  minX: number;
  minZ: number;
}

export function paint(streets: readonly Street[], { minX, minZ, maxX, maxZ }: Bounds, scale: number): Picture {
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

export function startMap(canvas: HTMLCanvasElement, pictures: () => Iterable<Picture>) {
  const g = canvas.getContext('2d')!;
  // two marks that do not disturb each other: the job's (amber circle) and the player's own (turquoise diamond)
  const job: { target?: Point; route: readonly number[] } = { route: [] };
  const own: typeof job = { route: [] };
  let friends: readonly Point[] = [];
  return {
    show(target?: Point, route: readonly number[] = []) {
      job.target = target;
      job.route = route;
    },
    mark(target?: Point, route: readonly number[] = []) {
      own.target = target;
      own.route = route;
    },
    /** Where friends who are online are: lilac squares, under every other mark. */
    friends(list: readonly Point[]) {
      friends = list;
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
      g.scale(zoom, zoom);
      for (const { picture, scale, minX, minZ } of pictures())
        g.drawImage(picture, minX - x, minZ - z, picture.width / scale, picture.height / scale);
      g.restore();
      g.fillStyle = '#c9a6ff';
      g.strokeStyle = '#0d1b36';
      g.lineWidth = 2;
      for (const [fx, fz] of friends) {
        const [px, py] = toEdge(at(fx, fz), size / 2 - 8);
        g.fillRect(px - 5, py - 5, 10, 10);
        g.strokeRect(px - 5, py - 5, 10, 10);
      }
      // the job is drawn last, over the player's own mark
      for (const [target, route, colour, sides] of [
        [own.target, own.route, '#2fd4c4', 4],
        // one line on the screen: while the player's own mark has a way, the job shows only its sign
        [job.target, own.route.length ? [] : job.route, '#ffb100', 0],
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
