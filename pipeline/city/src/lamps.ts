/**
 * Where the street lamps stand (team art draws them): the mapped ones, along the streets and the walks of parks and
 * squares, all over an open square and round a car park. No post on a crossing, on a carriageway, in a house or before
 * a door: `open` says where one may stand.
 */
import type { Road } from './lift.ts';
import { covered } from './plant.ts';
import type { Zebra } from './street.ts';

/** Team art's kinds: one arm; two arms on a post in the middle of an avenue; the lantern of parks and walks. */
export const LAMPS = ['lamp-road', 'lamp-avenue', 'lamp-park'] as const;
const [ROAD, AVENUE, PARK] = LAMPS.keys();

export interface Lamp {
  x: number;
  z: number;
  /** From the post towards the road, a unit vector; across it for an avenue. */
  nx: number;
  nz: number;
  /** Index into LAMPS. */
  kind: number;
}

const STREET = /^((motorway|trunk|primary|secondary|tertiary)(_link)?|unclassified|residential|living_street)$/;
const BIG = /^(motorway|trunk|primary|secondary)$/;
const WALK = /^(footway|pedestrian|path)$/;
/** Metres between the lamps of a street, of a wide street (its sides in turn), of a walk and of an open square. */
const APART = { street: 32, wide: 22, walk: 28, square: 26 };
const WIDE = 14;
/** The two carriageways of one avenue lie no farther apart than this, middle to middle, metres. */
const MEDIAN = 30;
/** No post of the same or another kind is closer than this to a new one, by the kind of the new one, metres. */
const CROWD = [14, 22, 14];
/** A lantern of a square stands only where no other lamp is closer than this: elsewhere it is light already. */
const DARK = 20;
/** How far inside the edge of a car park its lamps stand, metres: the first where no aisle runs. */
const INTO = [0.5, 2, 3.5];
const CELL = 32;

/**
 * The places of each road of one mapped way, `apart` metres along the whole way: it is cut at every junction, often
 * into pieces shorter than that. Each place is [x, z, towards-x, towards-z, number along the way].
 */
function spaced() {
  const gone = new Map<string, number>();
  return function* ({ id, line }: Road, apart: number) {
    const way = id.split(':')[0];
    let run = gone.get(way) ?? 0;
    let k = Math.ceil(run / apart - 0.5);
    for (let i = 2; i < line.length; i += 2) {
      const [ax, az] = [line[i - 2], line[i - 1]];
      const [dx, dz] = [line[i] - ax, line[i + 1] - az];
      const part = Math.hypot(dx, dz);
      if (!part) continue;
      for (; (k + 0.5) * apart < run + part; k++) {
        const t = ((k + 0.5) * apart - run) / part;
        yield [ax + dx * t, az + dz * t, dx / part, dz / part, k] as const;
      }
      run += part;
    }
    gone.set(way, run);
  };
}

interface Segment {
  road: Road;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** The pieces of the roads by place, for the nearest one. */
export function segments(roads: Road[]) {
  const cells = new Map<string, Segment[]>();
  for (const road of roads)
    for (let i = 2; i < road.line.length; i += 2) {
      const s = { road, ax: road.line[i - 2], az: road.line[i - 1], bx: road.line[i], bz: road.line[i + 1] };
      const [w, e] = [Math.min(s.ax, s.bx), Math.max(s.ax, s.bx)];
      const [n, so] = [Math.min(s.az, s.bz), Math.max(s.az, s.bz)];
      for (let cx = Math.floor((w - MEDIAN) / CELL); cx <= Math.floor((e + MEDIAN) / CELL); cx++)
        for (let cz = Math.floor((n - MEDIAN) / CELL); cz <= Math.floor((so + MEDIAN) / CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = cells.get(key);
          if (list) list.push(s);
          else cells.set(key, [s]);
        }
    }
  /** Every piece within MEDIAN of a place, with its nearest point. */
  return (x: number, z: number) =>
    (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).flatMap((s) => {
      const [vx, vz] = [s.bx - s.ax, s.bz - s.az];
      const t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz || 1)));
      const [px, pz] = [s.ax + vx * t, s.az + vz * t];
      const away = Math.hypot(px - x, pz - z);
      return away <= MEDIAN ? [{ ...s, px, pz, away }] : [];
    });
}

/** 1 or -1 along the line for a one-way road, 0 for a two-way one. */
export const way = ({ lanes: [forward, back] }: Road) => (!back ? 1 : !forward ? -1 : 0);

/**
 * `mapped` is [x, z, ...] of the lamps of the map; `open` says that a post may stand at a place, `park` that the place
 * is in a park or on a square, `squares` are the outlines of the paved ones, `lots` those of the car parks, with where a
 * post may stand in them. Bridges and tunnels get none.
 */
export function lamps(
  roads: Road[],
  mapped: number[],
  zebras: Zebra[],
  open: (x: number, z: number) => boolean,
  park: (x: number, z: number) => boolean,
  squares: number[][][] = [],
  lots: { rings: number[][][]; open: (x: number, z: number) => boolean } = { rings: [], open },
): Lamp[] {
  const ground = roads.filter((r) => !r.bridge && !r.tunnel);
  const streets = ground.filter((r) => r.drive && STREET.test(r.kind));
  const near = segments(streets);
  const bars = new Map<string, Zebra[]>();
  for (const zebra of zebras) {
    const key = `${Math.floor(zebra[0] / CELL)},${Math.floor(zebra[1] / CELL)}`;
    bars.set(key, [...(bars.get(key) ?? []), zebra]);
  }
  const onCrossing = (x: number, z: number) => {
    for (let dx = -CELL; dx <= CELL; dx += CELL)
      for (let dz = -CELL; dz <= CELL; dz += CELL)
        for (const [zx, zz, ux, uz, width] of bars.get(
          `${Math.floor((x + dx) / CELL)},${Math.floor((z + dz) / CELL)}`,
        ) ?? []) {
          const [ox, oz] = [x - zx, z - zz];
          if (Math.abs(ox * ux + oz * uz) < 3.5 && Math.abs(oz * ux - ox * uz) < width / 2 + 3) return true;
        }
    return false;
  };

  // No pole under a bridge: it would come through the deck.
  const decks = segments(roads.filter((r) => r.bridge));
  const stands = (x: number, z: number, may = open) =>
    may(x, z) && !onCrossing(x, z) && !decks(x, z).some((s) => s.away < s.road.width / 2 + 1);
  const along = spaced();

  const out: Lamp[] = [];
  const posts = new Map<string, Lamp[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  const add = (lamp: Lamp, room: number) => {
    for (let dx = -CELL; dx <= CELL; dx += CELL)
      for (let dz = -CELL; dz <= CELL; dz += CELL)
        if (posts.get(cell(lamp.x + dx, lamp.z + dz))?.some((p) => Math.hypot(p.x - lamp.x, p.z - lamp.z) < room))
          return;
    const here = posts.get(cell(lamp.x, lamp.z));
    if (here) here.push(lamp);
    else posts.set(cell(lamp.x, lamp.z), [lamp]);
    out.push(lamp);
  };

  // The map's own stand where they were seen, unless that is on a carriageway; they look at the nearest street or walk.
  const walks = segments(ground.filter((r) => WALK.test(r.kind)));
  for (let i = 0; i < mapped.length; i += 2) {
    const [x, z] = [mapped[i], mapped[i + 1]];
    if (!stands(x, z)) continue;
    const street = near(x, z).sort((a, b) => a.away - b.away)[0];
    const to = street ?? walks(x, z).sort((a, b) => a.away - b.away)[0];
    const [nx, nz] = to?.away ? [(to.px - x) / to.away, (to.pz - z) / to.away] : [1, 0];
    add({ x, z, nx, nz, kind: street && street.away < street.road.width / 2 + 6 ? ROAD : PARK }, 1);
  }

  for (const road of streets) {
    const one = way(road);
    const both = !one && (BIG.test(road.kind) || road.width >= WIDE);
    // A one-way carriageway wider than four lanes is too wide for one side: its kerbs in turn, or the median and a kerb.
    const broad = !!one && road.width > WIDE;
    for (const [px, pz, ux, uz, k] of along(road, both || broad ? APART.wide : APART.street)) {
      const flip = one || (both && k % 2 ? -1 : 1);
      // The kerb on the right of who drives this way: x east, z south.
      const [rx, rz] = [-uz * flip, ux * flip];
      const left = broad && k % 2 === 1;
      if (one && BIG.test(road.kind) && (!broad || left)) {
        // The other carriageway of the avenue runs the other way, on the left.
        const across = near(px, pz).filter((s) => {
          const length = Math.hypot(s.bx - s.ax, s.bz - s.az);
          const opposite = ((s.bx - s.ax) * ux + (s.bz - s.az) * uz) * one * way(s.road) < -0.9 * length;
          const left = -((s.px - px) * rx + (s.pz - pz) * rz);
          return BIG.test(s.road.kind) && opposite && left > 4 && Math.abs((s.px - px) * ux + (s.pz - pz) * uz) < 3;
        });
        const other = across.sort((a, b) => a.away - b.away)[0];
        if (other) {
          const [x, z] = [(px + other.px) / 2, (pz + other.pz) / 2];
          if (stands(x, z)) {
            add({ x, z, nx: rx, nz: rz, kind: AVENUE }, CROWD[AVENUE]);
            continue;
          }
        }
      }
      const side = left ? -1 : 1;
      const off = (road.width / 2 + 1) * side;
      const [x, z] = [px + rx * off, pz + rz * off];
      if (stands(x, z)) add({ x, z, nx: -rx * side, nz: -rz * side, kind: ROAD }, CROWD[ROAD]);
    }
  }

  for (const road of ground) {
    if (!WALK.test(road.kind)) continue;
    for (const [px, pz, ux, uz] of along(road, APART.walk)) {
      const off = road.width / 2 + 0.6;
      const [x, z] = [px - uz * off, pz + ux * off];
      if (park(x, z) && stands(x, z)) add({ x, z, nx: uz, nz: -ux, kind: PARK }, CROWD[PARK]);
    }
  }

  // A car park from its edges, or the cars would stand in the way of the posts and the posts in that of the cars.
  for (const [k, [ring]] of lots.rings.entries()) {
    const line = [...ring, ring[0], ring[1]];
    let turn = 0;
    for (let i = 2; i < line.length; i += 2) turn += line[i - 2] * line[i + 1] - line[i] * line[i - 1];
    for (const [px, pz, ux, uz] of along({ id: `lot${k}`, line } as Road, APART.square)) {
      const [nx, nz] = turn > 0 ? [-uz, ux] : [uz, -ux];
      const step = INTO.find((d) => stands(px + nx * d, pz + nz * d, lots.open));
      if (step) add({ x: px + nx * step, z: pz + nz * step, nx, nz, kind: ROAD }, DARK);
    }
  }

  // Last, what is still dark of the squares: a market or the ground before a hall is wider than its walks reach.
  for (const rings of squares) {
    const within = covered([rings], 0);
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < rings[0].length; i += 2) {
      [w, e] = [Math.min(w, rings[0][i]), Math.max(e, rings[0][i])];
      [n, s] = [Math.min(n, rings[0][i + 1]), Math.max(s, rings[0][i + 1])];
    }
    // As many as it takes from edge to edge, the rest left over alike on both sides.
    const first = (from: number, to: number) =>
      (from + to - (Math.ceil((to - from) / APART.square) - 1) * APART.square) / 2;
    for (let x = first(w, e); x <= e; x += APART.square)
      for (let z = first(n, s); z <= s; z += APART.square)
        if (within(x, z) && stands(x, z)) add({ x, z, nx: 1, nz: 0, kind: PARK }, DARK);
  }
  return out;
}
