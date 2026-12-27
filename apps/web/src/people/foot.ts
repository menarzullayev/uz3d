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
  /** The nearest free place for a circle that wants to be at x, z. */
  push(x: number, z: number, radius: number): [number, number];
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

  let [x, z] = solids.push(w.x + Math.sin(w.yaw) * w.speed * dt, w.z + Math.cos(w.yaw) * w.speed * dt, FOOT.radius);
  let floor = solids.floor(x, z, w.y);
  if (floor - w.y > FOOT.step) {
    [x, z] = [w.x, w.z];
    floor = solids.floor(x, z, w.y);
  }
  w.pace = Math.hypot(x - w.x, z - w.z) / dt;
  w.x = x;
  w.z = z;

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

/** Walls (closed outlines x, z, ...), tree trunks (x, z pairs) and the boxes of cars, on flat ground. */
export function city(
  outlines: number[][],
  trunks: number[],
  boxes: (near: (b: Box) => void, x: number, z: number) => void,
  height = 0.12,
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
  for (const ring of outlines)
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const [x0, z0, x1, z1] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 6));
      const cells = new Set<number>();
      for (let t = 0; t <= pieces; t++) cells.add(key(x0 + ((x1 - x0) * t) / pieces, z0 + ((z1 - z0) * t) / pieces));
      for (const k of cells) put(walls, k, x0, z0, x1, z1);
    }
  for (let i = 0; i < trunks.length; i += 2) put(posts, key(trunks[i], trunks[i + 1]), trunks[i], trunks[i + 1]);

  return {
    floor: () => height,
    push(x, z, radius) {
      /** Moves x, z away from a point until it is `keep` metres off. */
      const away = (px: number, pz: number, keep: number) => {
        const d = Math.hypot(x - px, z - pz);
        if (d >= keep || d < 1e-6) return;
        x = px + ((x - px) / d) * keep;
        z = pz + ((z - pz) / d) * keep;
      };
      // Twice: pushed out of one wall of a corner, one may stand in the other.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const k = key(x + i * CELL, z + j * CELL);
            const s = walls.get(k) ?? [];
            for (let n = 0; n < s.length; n += 4) {
              const [dx, dz] = [s[n + 2] - s[n], s[n + 3] - s[n + 1]];
              const t = clamp(((x - s[n]) * dx + (z - s[n + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
              away(s[n] + dx * t, s[n + 1] + dz * t, radius);
            }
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
