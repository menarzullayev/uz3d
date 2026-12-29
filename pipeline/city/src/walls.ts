// The walls and gates of the mahallas: the walls and fences the map has, and in front of the houses of a side street
// that stand back from it walls of our own. None of them touches a way, water or a door.
import { densify, type Road } from './lift.ts';
import type { Building } from './merge.ts';
import { covered } from './plant.ts';

/** An open line [x, z, ...] in city metres. */
export interface Wall {
  line: number[];
  height: number;
  /** 1 is a fence. */
  kind?: number;
  /** A closed gate in a wall: it has its own picture and colours. */
  gate?: boolean;
  /** Which of the colours: one a plot. */
  tone: number;
}
export type Barrier = Pick<Wall, 'line' | 'height' | 'kind'>;
/** Where no wall may be besides the ways. */
export interface Keep {
  /** Outlines: buildings, water, parking, pavilions, the walls a door has of its own. Each a list of rings. */
  areas: number[][][];
  /** Stops and doors: x, z, radius. */
  spots: [number, number, number][];
}

const STREET = /^(residential|living_street|unclassified)$/;
/** A wall keeps this far off the edge of a carriageway (a car is parked there) and off a footway, metres. */
const OFF_ROAD = 2;
const OFF_PATH = 0.6;
/** Our walls stand this far off the edge of their street: past the kerb, the ditch and a narrow pavement. */
const BACK = 2.4;
/** How far behind a wall the house it closes may stand: far less than the 40 m a house is bought from. */
const DEPTH = 14;
const STEP = 1.5;
/** Of ten houses along a street, so many have a wall before them. */
const WALLED = 7;
const HEIGHTS = [1.8, 2, 2.3, 2.5];
/** Plasters and brick: see mesh.ts. */
const TONES = 5;
const GATE = 2.4;
/** A wall of the map is left open so often, and so wide, so that no yard is closed to a car. */
const OPENING_EVERY = 60;
const OPENING = 4;

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

export type Piece = [ax: number, az: number, bx: number, bz: number, reach: number];
/** Line pieces by the 64 m cells their surroundings touch. */
export function lineIndex(pieces: Iterable<Piece>) {
  const cells = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const [ax, az, bx, bz, reach] = piece;
    for (let x = Math.floor((Math.min(ax, bx) - reach) / 64); x <= Math.floor((Math.max(ax, bx) + reach) / 64); x++)
      for (let z = Math.floor((Math.min(az, bz) - reach) / 64); z <= Math.floor((Math.max(az, bz) + reach) / 64); z++) {
        const list = cells.get(`${x},${z}`);
        if (list) list.push(piece);
        else cells.set(`${x},${z}`, [piece]);
      }
  }
  return (x: number, z: number) => cells.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) ?? [];
}

export const toPiece = (x: number, z: number, [ax, az, bx, bz]: Piece) => {
  const [vx, vz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
};

/** Every way above the ground, each piece with how far off its centre a wall has to stay. */
export function* ways(roads: Road[], road: number, path: number): Generator<Piece> {
  for (const { line, width, drive, tunnel } of roads)
    if (!tunnel)
      for (let i = 2; i < line.length; i += 2)
        yield [line[i - 2], line[i - 1], line[i], line[i + 1], width / 2 + (drive ? road : path)];
}

/** Metres round a gate that stay clear of trees, lamps and poles. */
const CLEAR = 2.5;
/** Whether a place is before a gate. */
export function atGate(walls: Wall[]) {
  const near = lineIndex(
    walls.flatMap((w): Piece[] => (w.gate ? [[w.line[0], w.line[1], w.line.at(-2)!, w.line.at(-1)!, CLEAR]] : [])),
  );
  return (x: number, z: number) => near(x, z).some((piece) => toPiece(x, z, piece) < CLEAR);
}

/** Whether a wall may stand at a place. */
export function freeOf(roads: Road[], { areas, spots }: Keep) {
  const near = lineIndex(ways(roads, OFF_ROAD, OFF_PATH));
  const inside = covered(areas, 0.5);
  const cells = new Map<string, [number, number, number][]>();
  for (const spot of spots) {
    const [x, z, r] = spot;
    for (let cx = Math.floor((x - r) / 64); cx <= Math.floor((x + r) / 64); cx++)
      for (let cz = Math.floor((z - r) / 64); cz <= Math.floor((z + r) / 64); cz++) {
        const list = cells.get(`${cx},${cz}`);
        if (list) list.push(spot);
        else cells.set(`${cx},${cz}`, [spot]);
      }
  }
  return (x: number, z: number) =>
    !near(x, z).some((piece) => toPiece(x, z, piece) < piece[4]) &&
    !(cells.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) ?? []).some(
      ([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r,
    ) &&
    !inside(x, z);
}

/** A line without the points it goes straight through. */
function straight(line: number[]) {
  const out = line.slice(0, 2);
  for (let i = 2; i < line.length - 2; i += 2) {
    const [ax, az] = out.slice(-2);
    const [x, z, bx, bz] = line.slice(i, i + 4);
    // A point at least every 8 m stays: the wall follows the ground between them.
    if (
      Math.hypot(bx - ax, bz - az) > 8 ||
      Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / (Math.hypot(bx - ax, bz - az) || 1) >= 0.1
    )
      out.push(x, z);
  }
  out.push(...line.slice(-2));
  return out.map((v) => Math.round(v * 100) / 100);
}

/** The walls and fences of the map, cut off wherever something has to pass, and left open here and there. */
function mapped(barriers: Barrier[], free: (x: number, z: number) => boolean): Wall[] {
  const walls: Wall[] = [];
  for (const { line, height, kind } of barriers) {
    const tone = hash(`${line[0]},${line[1]}`) % TONES;
    const points = densify(line, 1);
    let run: number[] = [];
    let along = 0;
    const close = () => {
      if (run.length >= 6) walls.push({ line: straight(run), height, ...(kind ? { kind } : {}), tone });
      run = [];
    };
    for (let i = 0; i < points.length; i += 2) {
      if (i) along += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
      // The middle of the first stretch is open too, so that a short ring round a yard has a way in.
      const open = (along + OPENING_EVERY - 6) % OPENING_EVERY < OPENING;
      if (open || !free(points[i], points[i + 1])) close();
      else {
        run.push(points[i], points[i + 1]);
        // A long wall comes in pieces of 60 m at most: each stands in the tile that holds its middle.
        if (run.length >= 120) {
          close();
          run.push(points[i], points[i + 1]);
        }
      }
    }
    close();
  }
  return walls;
}

/** Walls of our own before the houses of the side streets. */
function fronts(roads: Road[], buildings: Building[], free: (x: number, z: number) => boolean): Wall[] {
  const CELL = 16;
  const houses = new Map<string, { x: number; z: number; id: string }[]>();
  for (const b of buildings)
    if (b.kind === 'house') {
      const ring = b.rings[0];
      for (let i = 0; i < ring.length; i += 2) {
        const key = `${Math.floor(ring[i] / CELL)},${Math.floor(ring[i + 1] / CELL)}`;
        const corner = { x: ring[i], z: ring[i + 1], id: b.id };
        const list = houses.get(key);
        if (list) list.push(corner);
        else houses.set(key, [corner]);
      }
    }
  /** The nearest house on the far side of a place, seen from the street. */
  const behind = (x: number, z: number, nx: number, nz: number) => {
    let best: string | undefined;
    let far = DEPTH;
    for (let cx = Math.floor((x - DEPTH) / CELL); cx <= Math.floor((x + DEPTH) / CELL); cx++)
      for (let cz = Math.floor((z - DEPTH) / CELL); cz <= Math.floor((z + DEPTH) / CELL); cz++)
        for (const corner of houses.get(`${cx},${cz}`) ?? []) {
          const [dx, dz] = [corner.x - x, corner.z - z];
          const d = Math.hypot(dx, dz);
          if (dx * nx + dz * nz > 0 && d < far) {
            far = d;
            best = corner.id;
          }
        }
    return best;
  };

  const walls: Wall[] = [];
  /** The wall of one house along one side of a street, and which way the yard lies at its two ends. */
  interface Plot {
    seed: number;
    run: number[];
    first: [number, number];
    last: [number, number];
  }
  /** With a gate in its middle if it is long enough for one. */
  const front = ({ run }: Plot, height: number, tone: number) => {
    const points = run.length / 2;
    const gate = Math.ceil(GATE / STEP);
    const from = points >= gate + 5 ? Math.floor((points - gate) / 2) : -1;
    if (from < 0) walls.push({ line: straight(run), height, tone });
    else {
      walls.push({ line: straight(run.slice(0, 2 * from + 2)), height, tone });
      walls.push({
        line: straight(run.slice(2 * from, 2 * (from + gate) + 2)),
        height: height + 0.3,
        gate: true,
        tone,
      });
      walls.push({ line: straight(run.slice(2 * (from + gate))), height, tone });
    }
  };
  /** A wall turns back along its plot, so that it closes a yard and is no curtain. */
  const back = (x: number, z: number, [nx, nz]: [number, number], seed: number, height: number, tone: number) => {
    const length = 4 + ((seed >>> 20) % 3);
    let far = 0;
    while (far < length && free(x + nx * (far + 1), z + nz * (far + 1))) far++;
    if (far >= 2) walls.push({ line: straight([x, z, x + nx * far, z + nz * far]), height, tone });
  };
  const build = (plots: Plot[]) => {
    const joined = (a: Plot, b: Plot) => a.run.at(-2) === b.run[0] && a.run.at(-1) === b.run[1];
    plots.forEach((plot, i) => {
      const { seed, run, first, last } = plot;
      const height = HEIGHTS[(seed >>> 8) % HEIGHTS.length];
      const tone = (seed >>> 12) % TONES;
      front(plot, height, tone);
      if (!i || !joined(plots[i - 1], plot)) back(run[0], run[1], first, seed, height, tone);
      // Where the neighbour's wall goes on, now and then the yards are still walled off from each other.
      const open = i + 1 === plots.length || !joined(plot, plots[i + 1]);
      if (open || (seed >>> 16) % 4 === 0) back(run.at(-2)!, run.at(-1)!, last, seed, height, tone);
    });
  };
  for (const road of roads) {
    if (!STREET.test(road.kind) || road.bridge || road.tunnel) continue;
    const line = densify(road.line, STEP);
    for (const side of [-1, 1]) {
      let run: number[] = [];
      let house: string | undefined;
      let first: [number, number] = [0, 0];
      let last: [number, number] = [0, 0];
      const plots: Plot[] = [];
      const close = () => {
        if (house && run.length >= 6) {
          const seed = hash(house);
          if (seed % 10 < WALLED) plots.push({ seed, run, first, last });
        }
        run = [];
      };
      const add = (x: number, z: number, normal: [number, number]) => {
        if (!run.length) first = normal;
        last = normal;
        run.push(x, z);
      };
      for (let i = 0; i < line.length; i += 2) {
        const [p, q] = i + 2 < line.length ? [i, i + 2] : [i - 2, i];
        const length = Math.hypot(line[q] - line[p], line[q + 1] - line[p + 1]) || 1;
        const normal: [number, number] = [
          (-side * (line[q + 1] - line[p + 1])) / length,
          (side * (line[q] - line[p])) / length,
        ];
        const off = road.width / 2 + BACK;
        const [x, z] = [line[i] + normal[0] * off, line[i + 1] + normal[1] * off];
        const next = free(x, z) ? behind(x, z, ...normal) : undefined;
        if (next !== house) {
          // Neighbours share the point where one wall ends and the other begins.
          if (house && next) add(x, z, normal);
          close();
          house = next;
        }
        // Offset points jump at a sharp bend of the street, and fold back inside one: no piece is strung over either.
        const gap = run.length ? Math.hypot(x - run[run.length - 2], z - run[run.length - 1]) : STEP;
        if (next && gap > 2 * STEP) close();
        if (next && (!run.length || gap > 0.5)) add(x, z, normal);
      }
      close();
      build(plots);
    }
  }
  return walls;
}

export function yardWalls(roads: Road[], buildings: Building[], barriers: Barrier[], keep: Keep): Wall[] {
  const free = freeOf(roads, keep);
  const real = mapped(barriers, free);
  // Ours stand where the map has none.
  const taken = lineIndex(
    real.flatMap(({ line }) =>
      Array.from({ length: line.length / 2 - 1 }, (_, i): Piece => {
        const [ax, az, bx, bz] = line.slice(2 * i, 2 * i + 4);
        return [ax, az, bx, bz, 4];
      }),
    ),
  );
  const own = fronts(roads, buildings, (x, z) => free(x, z) && !taken(x, z).some((p) => toPiece(x, z, p) < p[4]));
  // Between two sampled points a piece may still clip the corner of a way: such a piece is left out.
  const hit = trespassing(roads);
  return [...real, ...own].flatMap((wall) => without(wall, hit));
}

/** Whether two pieces cross: then their distance is nothing. */
const cross = ([ax, az, bx, bz]: Piece, [cx, cz, dx, dz]: Piece) => {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) =>
    Math.sign((qx - px) * (z - pz) - (qz - pz) * (x - px));
  return (
    side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 &&
    side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0
  );
};

/**
 * Whether a straight piece comes nearer than 1 m to the edge of a carriageway, or onto a footway: measured piece against
 * piece, not at sampled points.
 */
function trespassing(roads: Road[]) {
  const near = lineIndex(ways(roads, 1, 0));
  return (ax: number, az: number, bx: number, bz: number) => {
    const wall: Piece = [ax, az, bx, bz, 0];
    const length = Math.hypot(bx - ax, bz - az);
    // Ways near any stretch of the piece: asked every 50 m, less than a cell.
    const around = [near(bx, bz)];
    for (let s = 0; s < length; s += 50)
      around.push(near(ax + ((bx - ax) * s) / length, az + ((bz - az) * s) / length));
    return around.some((list) =>
      list.some(
        (way) =>
          cross(wall, way) ||
          Math.min(
            toPiece(ax, az, way),
            toPiece(bx, bz, way),
            toPiece(way[0], way[1], wall),
            toPiece(way[2], way[3], wall),
          ) < way[4],
      ),
    );
  };
}

/** A wall without the pieces that may not be: what is left of it, each run a wall of its own. */
function without(wall: Wall, hit: (ax: number, az: number, bx: number, bz: number) => boolean): Wall[] {
  const { line } = wall;
  const out: Wall[] = [];
  let from = 0;
  for (let i = 2; i <= line.length; i += 2)
    if (i === line.length || hit(line[i - 2], line[i - 1], line[i], line[i + 1])) {
      if (i - from >= 4) out.push(from || i < line.length ? { ...wall, line: line.slice(from, i) } : wall);
      from = i;
    }
  return out;
}

/** How many pieces of wall stand where trespassing() says none may. The pipeline writes no city where this is not 0. */
export function trespass(walls: Wall[], roads: Road[]): number {
  const hit = trespassing(roads);
  let count = 0;
  for (const { line } of walls)
    for (let i = 2; i < line.length; i += 2) if (hit(line[i - 2], line[i - 1], line[i], line[i + 1])) count++;
  return count;
}

/**
 * Where a yard wall ends or turns a corner, a post stands: the two faces of a wall are hardly apart, and an open end
 * shows it as a board. [x, z, ux, uz, height]: the way of one wall there, and the higher of the walls.
 */
export function posts(walls: Wall[]): [number, number, number, number, number][] {
  type End = { x: number; z: number; ways: [number, number][]; height: number };
  const ends = new Map<string, End>();
  const reach = (x: number, z: number, tx: number, tz: number, height: number) => {
    const key = `${Math.round(x * 5)},${Math.round(z * 5)}`;
    const length = Math.hypot(tx - x, tz - z);
    if (!length) return;
    let end = ends.get(key);
    if (!end) ends.set(key, (end = { x, z, ways: [], height }));
    end.ways.push([(tx - x) / length, (tz - z) / length]);
    end.height = Math.max(end.height, height);
  };
  for (const { line, height, kind } of walls) {
    // Fences of the map are bars: nothing of them looks like a board.
    if (kind) continue;
    for (let i = 2; i < line.length; i += 2) {
      reach(line[i - 2], line[i - 1], line[i], line[i + 1], height);
      reach(line[i], line[i + 1], line[i - 2], line[i - 1], height);
    }
  }
  const out: [number, number, number, number, number][] = [];
  for (const { x, z, ways, height } of ends.values()) {
    const [ux, uz] = ways[0];
    // Where the wall only goes on (two ways, against each other) there is nothing to hide.
    if (ways.length === 2 && ux * ways[1][0] + uz * ways[1][1] < -0.9) continue;
    out.push([x, z, ux, uz, height]);
  }
  return out;
}
