// The player on foot: moving, jumping, steps, and what cannot be walked through. No graphics or input here.
export const FOOT = {
  /** m/s */
  walk: 1.5,
  run: 4.5,
  /** Through the water of an ariq. */
  wade: 0.8,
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
  /** Where one was last found not to be shut in: not asked again nearby. */
  open: [number, number];
  /** The height one last stood at. */
  level: number;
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
  /** Whether walls and houses close the place in all round; `banks`: stretches beyond which one cannot go either. */
  shutIn?(x: number, z: number, banks?: number[][]): boolean;
  /** The water one would stand in: deep is not walked into, shallow is waded. */
  water?(x: number, z: number, y: number): 'deep' | 'shallow' | undefined;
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
  open: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
  level: y,
});

export function within(x: number, z: number, ring: number[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    if (
      ring[i + 1] > z !== ring[j + 1] > z &&
      x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]
    )
      inside = !inside;
  return inside;
}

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
  // An ariq is waded at a slow walk; jumping, one is over it.
  if (w.grounded && solids.water?.(w.x, w.z, w.y) === 'shallow') w.speed = Math.min(w.speed, FOOT.wade);
  // Back means: turn round and come towards the camera.
  if (moving) w.yaw += turnTo(w.yaw, w.look + (keys.back ? Math.PI : 0)) * Math.min(1, dt * 14);

  const [wantX, wantZ] = [w.x + Math.sin(w.yaw) * w.speed * dt, w.z + Math.cos(w.yaw) * w.speed * dt];
  let [x, z] = solids.push(wantX, wantZ, FOOT.radius, w.through);
  // Deep water stops one as a wall does, sliding along the bank. Who is in it already walks out. It is asked from
  // where one last stood: a jump gets under no low deck.
  if (w.grounded) w.level = w.y;
  const deep = (px: number, pz: number) => solids.water?.(px, pz, w.level) === 'deep';
  if (deep(x, z) && !deep(w.x, w.z)) [x, z] = !deep(x, w.z) ? [x, w.z] : !deep(w.x, z) ? [w.x, z] : [w.x, w.z];
  let floor = solids.floor(x, z, w.y);
  if (floor - w.y > FOOT.step) {
    [x, z] = [w.x, w.z];
    floor = solids.floor(x, z, w.y);
  }
  w.pace = Math.hypot(x - w.x, z - w.z) / dt;
  w.x = x;
  w.z = z;
  // Nobody is shut in a yard: who pushes at a wall with no way round it is let through.
  const atWall = () => solids.atWall?.(x, z, FOOT.radius + 0.1) ?? false;
  if (w.through) w.through = atWall();
  else if (moving && w.speed > 0.5 && w.pace < 0.35 * w.speed) {
    w.held += dt;
    if (w.held > HELD) {
      w.held = 0;
      // Asked only at a yard wall, and once at a place: nothing else is let through, and the answer stays.
      if (Math.hypot(x - w.open[0], z - w.open[1]) > 2 && atWall()) {
        w.through = solids.shutIn?.(x, z) ?? false;
        if (!w.through) w.open = [x, z];
      }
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

/** Whether two stretches, p to q and a to b (s[n] on), touch or cross. */
function crosses(px: number, pz: number, qx: number, qz: number, s: number[], n: number) {
  const side = (x0: number, z0: number, x1: number, z1: number, x: number, z: number) =>
    (x1 - x0) * (z - z0) - (z1 - z0) * (x - x0);
  return (
    side(px, pz, qx, qz, s[n], s[n + 1]) * side(px, pz, qx, qz, s[n + 2], s[n + 3]) < 0 &&
    side(s[n], s[n + 1], s[n + 2], s[n + 3], px, pz) * side(s[n], s[n + 1], s[n + 2], s[n + 3], qx, qz) < 0
  );
}

/** Metres between the places looked at, and how far a way out is followed. */
const STEP = 0.5;
const REACH = 100;

/**
 * Whether there is no way out of a place for a person: a search over the places their middle could be, half a metre
 * apart, that never gets `reach` metres away. A stretch is x0, z0, x1, z1 and how near the middle comes to its line.
 */
export function enclosed(stretches: Iterable<number[]>, x: number, z: number, reach = REACH) {
  const half = Math.round(reach / STEP);
  const n = 2 * half + 1;
  const [x0, z0] = [x - half * STEP, z - half * STEP];
  // Places nobody can stand at, and those already gone to.
  const taken = new Uint8Array(n * n);
  for (const [ax, az, bx, bz, keep] of stretches) {
    const [dx, dz] = [bx - ax, bz - az];
    const length = dx * dx + dz * dz || 1;
    const samples = Math.ceil(Math.hypot(dx, dz) / STEP) || 1;
    const around = keep + STEP / 2;
    for (let k = 0; k <= samples; k++) {
      const [sx, sz] = [ax + (dx * k) / samples, az + (dz * k) / samples];
      const last = [Math.floor((sx + around - x0) / STEP), Math.floor((sz + around - z0) / STEP)];
      for (let i = Math.max(0, Math.ceil((sx - around - x0) / STEP)); i <= Math.min(n - 1, last[0]); i++)
        for (let j = Math.max(0, Math.ceil((sz - around - z0) / STEP)); j <= Math.min(n - 1, last[1]); j++) {
          const [px, pz] = [x0 + i * STEP, z0 + j * STEP];
          const t = clamp(((px - ax) * dx + (pz - az) * dz) / length, 0, 1);
          if (Math.hypot(px - ax - dx * t, pz - az - dz * t) < keep - 1e-6) taken[j * n + i] = 1;
        }
    }
  }
  const next = [half * n + half];
  taken[next[0]] = 1;
  // The way leading off is taken first, so that an open place is left at once; only a closed one is searched through.
  for (let c = next.pop(); c !== undefined; c = next.pop()) {
    const [i, j] = [c % n, Math.floor(c / n)];
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) return false;
    const [di, dj] = [i < half ? -1 : 1, j < half ? -n : n];
    for (const to of [c - di, c - dj, c + di, c + dj])
      if (!taken[to]) {
        taken[to] = 1;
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
    shutIn(x, z, banks = []) {
      // Everything that stands: houses, yard walls and tree trunks, as near as each lets a person come.
      const near: number[][] = [];
      const add = (ax: number, az: number, bx: number, bz: number, keep: number) => {
        if (Math.min(ax, bx) > x + REACH || Math.max(ax, bx) < x - REACH) return;
        if (Math.min(az, bz) > z + REACH || Math.max(az, bz) < z - REACH) return;
        near.push([ax, az, bx, bz, keep]);
      };
      for (const ring of outlines)
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          add(ring[i], ring[i + 1], ring[j], ring[j + 1], FOOT.radius);
        }
      for (const line of yards)
        for (let i = 2; i < line.length; i += 2)
          add(line[i - 2], line[i - 1], line[i], line[i + 1], FOOT.radius + WALL);
      for (let i = 0; i < trunks.length; i += 2)
        add(trunks[i], trunks[i + 1], trunks[i], trunks[i + 1], FOOT.radius + 0.18);
      for (const [ax, az, bx, bz] of banks) add(ax, az, bx, bz, FOOT.radius);
      return enclosed(near, x, z);
    },
    push(x, z, radius, through) {
      const [fromX, fromZ] = [x, z];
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
      /** Whether the straight way from one place to another goes over a yard wall. */
      const over = (px: number, pz: number, qx: number, qz: number) => {
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const s = fences.get(key(qx + i * CELL, qz + j * CELL)) ?? [];
            for (let n = 0; n < s.length; n += 4) if (crosses(px, pz, qx, qz, s, n)) return true;
          }
        return false;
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
      // Neither a car nor a corner carries anyone over a yard wall: then they stay by it, car or no car.
      if (!through && over(fromX, fromZ, x, z)) {
        [x, z] = [fromX, fromZ];
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) off(fences.get(key(x + i * CELL, z + j * CELL)), radius + WALL);
      }
      return [x, z];
    },
  };
}
