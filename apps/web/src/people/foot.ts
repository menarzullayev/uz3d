// The player on foot: moving, jumping, steps, and what cannot be walked through. No graphics or input here.
export const FOOT = {
  /** m/s */
  walk: 1.5,
  run: 4.5,
  jump: 4.2,
  gravity: 9.8,
  /** Metres: the highest edge a person steps onto. */
  step: 0.45,
  radius: 0.3,
  /** Radians a second when turning. */
  turn: 2.4,
};
/** Half the thickness of a yard wall, as the cars have it (core physics/terrain.ts). */
const WALL = 0.15;
/** Seconds of pushing at something before it is asked whether one is shut in. */
const HELD = 1;

export interface Walker {
  x: number;
  y: number;
  z: number;
  /** Where the body faces and where the camera looks, radians. */
  yaw: number;
  look: number;
  vy: number;
  speed: number;
  /** How fast one really gets on, m/s: less than `speed` against a wall. The legs move at this. */
  pace: number;
  grounded: boolean;
  /** How long one has been pushing at something, seconds. */
  held: number;
  /** Let through the yard walls, until clear of them: one was shut in. */
  through: boolean;
}
export interface Keys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  jump: boolean;
}
export interface Solids {
  /** Height of what one stands on. `y` is where the feet are now: a bridge above the head is walked under. */
  floor(x: number, z: number, y?: number): number;
  /** The nearest free place for a circle that wants to be at x, z. `through` the yard walls does not stop it. */
  push(x: number, z: number, radius: number, through?: boolean): [number, number];
  /** Whether a yard wall is within `radius`. */
  atWall?(x: number, z: number, radius: number): boolean;
  /** Whether walls and houses close the place in all round. */
  shutIn?(x: number, z: number): boolean;
  /** How far one sees from x, z towards tx, tz before a yard wall: a place on that way. */
  sight?(x: number, z: number, tx: number, tz: number): [number, number];
}

export const walker = (x: number, y: number, z: number, yaw: number): Walker => ({
  x,
  y,
  z,
  yaw,
  look: yaw,
  vy: 0,
  speed: 0,
  pace: 0,
  grounded: true,
  held: 0,
  through: false,
});

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function walk(w: Walker, keys: Keys, solids: Solids, dt: number) {
  // Short steps, so that a slow frame cannot carry anyone through a wall.
  for (let left = dt; left > 1e-6; left -= 1 / 60) substep(w, keys, solids, Math.min(left, 1 / 60));
}

function substep(w: Walker, keys: Keys, solids: Solids, dt: number) {
  w.look += (Number(keys.left) - Number(keys.right)) * FOOT.turn * dt;
  const moving = keys.forward !== keys.back;
  const want = moving ? (keys.run ? FOOT.run : FOOT.walk) : 0;
  w.speed += clamp(want - w.speed, -14 * dt, 9 * dt);
  // Back means: turn round and come towards the camera.
  if (moving) w.yaw += turnTo(w.yaw, w.look + (keys.back ? Math.PI : 0)) * Math.min(1, dt * 14);

  const [wantX, wantZ] = [w.x + Math.sin(w.yaw) * w.speed * dt, w.z + Math.cos(w.yaw) * w.speed * dt];
  let [x, z] = solids.push(wantX, wantZ, FOOT.radius, w.through);
  let floor = solids.floor(x, z, w.y);
  if (floor - w.y > FOOT.step) {
    [x, z] = [w.x, w.z];
    floor = solids.floor(x, z, w.y);
  }
  w.pace = Math.hypot(x - w.x, z - w.z) / dt;
  w.x = x;
  w.z = z;
  // Nobody is shut in a yard: who pushes at a wall with no way round it is let through.
  if (w.through) w.through = solids.atWall?.(x, z, FOOT.radius + 0.1) ?? false;
  else if (moving && w.speed > 0.5 && w.pace < 0.35 * w.speed) {
    w.held += dt;
    if (w.held > HELD) {
      w.held = 0;
      w.through = solids.shutIn?.(x, z) ?? false;
    }
  } else w.held = 0;

  if (keys.jump && w.grounded) {
    w.vy = FOOT.jump;
    w.grounded = false;
  }
  if (w.grounded && w.y - floor <= FOOT.step) {
    w.y += (floor - w.y) * Math.min(1, dt * 18);
    w.vy = 0;
    return;
  }
  w.vy -= FOOT.gravity * dt;
  w.y += w.vy * dt;
  w.grounded = w.vy <= 0 && w.y <= floor;
  if (w.grounded) {
    w.y = floor;
    w.vy = 0;
  }
}

/** Where one stands to get in: beside the driver's (left) door, facing the way the car does. */
export function doorSpot(x: number, z: number, yaw: number, halfWidth = 0) {
  // The getting-in clip ends 0.75 m to the right of here; beside a wide van one has to stand farther out.
  const side = Math.max(1.13, halfWidth + FOOT.radius + 0.01);
  return { x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side, yaw };
}

/** No wall or trunk between the middle of the car and the spot beside it. */
export function reachable(walls: Solids, x: number, z: number, spot: { x: number; z: number }) {
  return [0.25, 0.5, 0.75, 1].every((t) => {
    const [px, pz] = [x + (spot.x - x) * t, z + (spot.z - z) * t];
    const [qx, qz] = walls.push(px, pz, FOOT.radius);
    return Math.hypot(qx - px, qz - pz) < 0.01;
  });
}

export interface Box {
  x: number;
  z: number;
  yaw: number;
  halfWidth: number;
  halfLength: number;
}

/** Whether two stretches, p to q and a to b, touch or cross. */
function crosses(px: number, pz: number, qx: number, qz: number, [ax, az, bx, bz]: number[]) {
  if (Math.max(ax, bx) < Math.min(px, qx) || Math.min(ax, bx) > Math.max(px, qx)) return false;
  if (Math.max(az, bz) < Math.min(pz, qz) || Math.min(az, bz) > Math.max(pz, qz)) return false;
  const side = (x0: number, z0: number, x1: number, z1: number, x: number, z: number) =>
    (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
  return (
    side(px, pz, qx, qz, ax, az) * side(px, pz, qx, qz, bx, bz) <= 0 &&
    side(ax, az, bx, bz, px, pz) * side(ax, az, bx, bz, qx, qz) <= 0
  );
}

/**
 * Whether walls (x0, z0, x1, z1 each) close a place in all round: water poured over squares of a metre from it never
 * gets `reach` metres away. A crack narrower than a person is no way out, so each wall counts a little longer.
 */
export function enclosed(walls: Iterable<number[]>, x: number, z: number, reach = 60) {
  const n = 2 * reach + 1;
  // Of each square: 1 a wall between it and the next to the east, 2 and the next to the south.
  const shut = new Uint8Array(n * n);
  const [x0, z0] = [x - reach, z - reach];
  const clamped = (v: number) => clamp(v, 0, n - 2);
  for (const [ax, az, bx, bz] of walls) {
    const long = Math.hypot(bx - ax, bz - az) || 1;
    const [ex, ez] = [((bx - ax) / long) * FOOT.radius, ((bz - az) / long) * FOOT.radius];
    const wall = [ax - ex, az - ez, bx + ex, bz + ez];
    for (let i = clamped(Math.floor(Math.min(ax, bx) - x0) - 1); i <= clamped(Math.ceil(Math.max(ax, bx) - x0)); i++)
      for (
        let j = clamped(Math.floor(Math.min(az, bz) - z0) - 1);
        j <= clamped(Math.ceil(Math.max(az, bz) - z0));
        j++
      ) {
        if (crosses(x0 + i, z0 + j, x0 + i + 1, z0 + j, wall)) shut[j * n + i] |= 1;
        if (crosses(x0 + i, z0 + j, x0 + i, z0 + j + 1, wall)) shut[j * n + i] |= 2;
      }
  }
  const seen = new Uint8Array(n * n);
  const next = [reach * n + reach];
  seen[next[0]] = 1;
  for (let k = 0; k < next.length; k++) {
    const c = next[k];
    const [i, j] = [c % n, Math.floor(c / n)];
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) return false;
    for (const [to, open] of [
      [c + 1, !(shut[c] & 1)],
      [c - 1, !(shut[c - 1] & 1)],
      [c + n, !(shut[c] & 2)],
      [c - n, !(shut[c - n] & 2)],
    ] as const)
      if (open && !seen[to]) {
        seen[to] = 1;
        next.push(to);
      }
  }
  return true;
}

/**
 * Walls (closed outlines x, z, ...), tree trunks (x, z pairs), the boxes of cars and yard walls (open lines x, z, ...),
 * on flat ground.
 */
export function city(
  outlines: number[][],
  trunks: number[],
  boxes: (near: (b: Box) => void, x: number, z: number) => void,
  height = 0.12,
  yards: number[][] = [],
): Solids {
  const CELL = 16;
  const key = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
  const walls = new Map<number, number[]>();
  const posts = new Map<number, number[]>();
  const put = (map: Map<number, number[]>, k: number, ...v: number[]) => {
    const list = map.get(k);
    if (list) list.push(...v);
    else map.set(k, v);
  };
  const fences = new Map<number, number[]>();
  /** Under every cell the stretch goes through. */
  const file = (map: Map<number, number[]>, x0: number, z0: number, x1: number, z1: number) => {
    const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 6));
    const cells = new Set<number>();
    for (let t = 0; t <= pieces; t++) cells.add(key(x0 + ((x1 - x0) * t) / pieces, z0 + ((z1 - z0) * t) / pieces));
    for (const k of cells) put(map, k, x0, z0, x1, z1);
  };
  for (const ring of outlines)
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      file(walls, ring[i], ring[i + 1], ring[j], ring[j + 1]);
    }
  for (const line of yards)
    for (let i = 2; i < line.length; i += 2) file(fences, line[i - 2], line[i - 1], line[i], line[i + 1]);
  /** The point of the stretch at s[n] that is nearest to x, z. */
  const nearest = (s: number[], n: number, x: number, z: number): [number, number] => {
    const [dx, dz] = [s[n + 2] - s[n], s[n + 3] - s[n + 1]];
    const t = clamp(((x - s[n]) * dx + (z - s[n + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return [s[n] + dx * t, s[n + 1] + dz * t];
  };
  for (let i = 0; i < trunks.length; i += 2) put(posts, key(trunks[i], trunks[i + 1]), trunks[i], trunks[i + 1]);

  return {
    floor: () => height,
    atWall(x, z, radius) {
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const s = fences.get(key(x + i * CELL, z + j * CELL)) ?? [];
          for (let n = 0; n < s.length; n += 4) {
            const [px, pz] = nearest(s, n, x, z);
            if (Math.hypot(x - px, z - pz) < radius + WALL) return true;
          }
        }
      return false;
    },
    sight(x, z, tx, tz) {
      const [rx, rz] = [tx - x, tz - z];
      let far = 1;
      // The way is a few metres long: the cells round its middle hold every wall that could cross it.
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const s = fences.get(key(x + rx / 2 + i * CELL, z + rz / 2 + j * CELL)) ?? [];
          for (let n = 0; n < s.length; n += 4) {
            const [qx, qz] = [s[n + 2] - s[n], s[n + 3] - s[n + 1]];
            const d = rx * qz - rz * qx;
            if (!d) continue;
            const t = ((s[n] - x) * qz - (s[n + 1] - z) * qx) / d;
            const u = ((s[n] - x) * rz - (s[n + 1] - z) * rx) / d;
            // A little short of the wall, not in it.
            if (t > 0 && u >= 0 && u <= 1) far = Math.min(far, t - (WALL + 0.1) / (Math.hypot(rx, rz) || 1));
          }
        }
      far = Math.max(0, far);
      return [x + rx * far, z + rz * far];
    },
    shutIn(x, z) {
      const reach = 60;
      const near: number[][] = [];
      for (const map of [walls, fences])
        for (let i = -4; i <= 4; i++)
          for (let j = -4; j <= 4; j++) {
            const s = map.get(key(x + i * CELL, z + j * CELL)) ?? [];
            for (let n = 0; n < s.length; n += 4) near.push(s.slice(n, n + 4));
          }
      return enclosed(near, x, z, reach);
    },
    push(x, z, radius, through) {
      /** Moves x, z away from a point until it is `keep` metres off. */
      const away = (px: number, pz: number, keep: number) => {
        const d = Math.hypot(x - px, z - pz);
        if (d >= keep || d < 1e-6) return;
        x = px + ((x - px) / d) * keep;
        z = pz + ((z - pz) / d) * keep;
      };
      /** Away from every stretch of the list; most are nowhere near, and are passed over by their ends alone. */
      const off = (s: number[] | undefined, keep: number) => {
        for (let n = 0; s && n < s.length; n += 4) {
          if ((s[n] - x >= keep && s[n + 2] - x >= keep) || (x - s[n] >= keep && x - s[n + 2] >= keep)) continue;
          if ((s[n + 1] - z >= keep && s[n + 3] - z >= keep) || (z - s[n + 1] >= keep && z - s[n + 3] >= keep))
            continue;
          away(...nearest(s, n, x, z), keep);
        }
      };
      // Twice: pushed out of one wall of a corner, one may stand in the other.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const k = key(x + i * CELL, z + j * CELL);
            off(walls.get(k), radius);
            if (!through) off(fences.get(k), radius + WALL);
            const p = posts.get(k) ?? [];
            for (let n = 0; n < p.length; n += 2) away(p[n], p[n + 1], radius + 0.18);
          }
        boxes(
          (b) => {
            const [fx, fz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
            let along = (x - b.x) * fx + (z - b.z) * fz;
            let across = (x - b.x) * fz - (z - b.z) * fx;
            const [l, w] = [b.halfLength + radius, b.halfWidth + radius];
            if (Math.abs(along) >= l || Math.abs(across) >= w) return;
            // Out through the nearest side.
            if (l - Math.abs(along) < w - Math.abs(across)) along = Math.sign(along || 1) * l;
            else across = Math.sign(across || 1) * w;
            x = b.x + along * fx + across * fz;
            z = b.z + along * fz - across * fx;
          },
          x,
          z,
        );
      }
      return [x, z];
    },
  };
}
