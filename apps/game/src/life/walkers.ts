// Pedestrians as a function of the time of day: whoever has the same streets and the same time (every client, and the
// game server when its rules need them) finds the same people at the same places, so nothing has to be sent. People go round a block of street between two zebra crossings, wait there for
// their light, and some wait at a bus stop. No graphics here.

/** A drivable street: x, z pairs in metres, and its width. */
export interface Street {
  p: number[];
  width: number;
  /** A number that stays when streets come and go; without it the place in the list counts. */
  id?: number;
  /** For people only: they walk on it, not beside it, and cross nothing. */
  path?: boolean;
  /** Passers-by here too though it is narrow or short, as every pavement of the tile city. */
  every?: boolean;
  /** Traffic lights, by the metres along the street: whether who crosses there may set off at a time, seconds. */
  lights?: { at: number; may: (time: number) => boolean }[];
  /** Painted crossings, metres along the street. Given by a city that says where they are: then people cross there and
   * at lights, nowhere else. */
  zebras?: number[];
}
/** A stretch of street between two crossings. Crossing `id` is at `from`, crossing `id + 1` at `to` (metres along it). */
export interface Block {
  id: number;
  street: Street;
  /** Metres along the street at every point of it. */
  run: number[];
  from: number;
  to: number;
  /** Whether the pavement to the right (+1) and to the left (-1) is clear of other roads. */
  open: [boolean, boolean];
  /** The traffic light at `from` and at `to`, where there is one. */
  may: [((time: number) => boolean)?, ((time: number) => boolean)?];
  /** Whether people cross at `from` and at `to`. */
  cross: [boolean, boolean];
  /** A circle that holds everybody of this block. */
  x: number;
  z: number;
  r: number;
}
/** Until `end` seconds into the round: from d0, s0 to d1, s1 (metres along the street, metres to its side). */
interface Leg {
  end: number;
  d0: number;
  d1: number;
  s0: number;
  s1: number;
}
export interface Walker {
  id: number;
  block: Block;
  legs: Leg[];
  /** Seconds after which everything repeats; a whole number of light cycles. */
  period: number;
  phase: number;
  /** Looks at a phone while waiting. */
  phone: boolean;
  /** Metres to the side of the round of the one before: two who walk together. */
  beside: number;
  /** 0..1: at home while the share of people out is below this. */
  rank: number;
}
export interface Step {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}

/** Seconds. A crossing lets people start during the first `start` seconds of every `cycle`. */
export const LIGHT = { cycle: 60, start: 8 };
/** Metres from a street end to its first crossing. */
const MARGIN = 6;

const mod = (v: number, m: number) => ((v % m) + m) % m;
/** When crossing `id` may be entered. Neighbours are not in step with each other. */
export const green = (id: number, time: number) => mod(time + id * 17, LIGHT.cycle) < LIGHT.start;

const random = (seed: number) => {
  let s = Math.imul(seed + 1, 0x9e3779b1) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
};

/** Where the street is after d metres. */
function along({ p }: Street, run: number[], d: number): [number, number] {
  let i = 1;
  while (i < run.length - 1 && run[i] < d) i++;
  const f = Math.min(1, Math.max(0, (d - run[i - 1]) / (run[i] - run[i - 1] || 1)));
  const k = (i - 1) * 2;
  return [p[k] + (p[k + 2] - p[k]) * f, p[k + 1] + (p[k + 3] - p[k + 1]) * f];
}

/** The point s metres to the side of the street after d metres, and the street's direction there. */
export function place(b: Block, d: number, s: number) {
  const [x, z] = along(b.street, b.run, d);
  // The direction is taken over a few metres, so that nobody jumps sideways at a bend.
  const [ax, az] = along(b.street, b.run, d - 4);
  const [bx, bz] = along(b.street, b.run, d + 4);
  const l = Math.hypot(bx - ax, bz - az) || 1;
  const [dx, dz] = [(bx - ax) / l, (bz - az) / l];
  return { x: x - dz * s, z: z + dx * s, dx, dz };
}

// Wide enough for the widest road: its half and half a sampling step stay under one cell.
const CELL = 24;
/** Is this point on the road of another street? `beside`: of one running the same way, otherwise of a crossing one. */
function roads(streets: Street[]) {
  const key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  const cell = (x: number) => Math.floor(x / CELL);
  const grid = new Map<number, [number, number, number, number, number, Street][]>();
  for (const street of streets) {
    const { p, width } = street;
    for (let n = 0; n + 3 < p.length; n += 2) {
      const [x0, z0, x1, z1] = [p[n], p[n + 1], p[n + 2], p[n + 3]];
      const pieces = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (CELL / 2)) || 1;
      const cells = new Set<number>();
      for (let t = 0; t <= pieces; t++)
        cells.add(key(cell(x0 + ((x1 - x0) * t) / pieces), cell(z0 + ((z1 - z0) * t) / pieces)));
      for (const c of cells) {
        const list = grid.get(c);
        if (list) list.push([x0, z0, x1, z1, width / 2, street]);
        else grid.set(c, [[x0, z0, x1, z1, width / 2, street]]);
      }
    }
  }
  return (x: number, z: number, own: Street, dx: number, dz: number, beside: boolean) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [x0, z0, x1, z1, half, street] of grid.get(key(cell(x) + i, cell(z) + j)) ?? []) {
          if (street === own) continue;
          const [ex, ez] = [x1 - x0, z1 - z0];
          const l = ex * ex + ez * ez || 1;
          const t = Math.min(1, Math.max(0, ((x - x0) * ex + (z - z0) * ez) / l));
          const [ax, az] = [x - x0 - ex * t, z - z0 - ez * t];
          if (ax * ax + az * az >= (half + 0.3) ** 2) continue;
          if (Math.abs(ex * dx + ez * dz) / Math.sqrt(l) > 0.7 === beside) return true;
        }
    return false;
  };
}

/** `shut`: where no footway is walked, whatever the map draws there. */
// shortcut: pavements beside a carriageway ignore it, until a place has its entrance on one.
export function blocks(streets: Street[], shut: (x: number, z: number) => boolean = () => false): Block[] {
  const out: Block[] = [];
  const onRoad = roads(streets.filter((street) => !street.path));
  streets.forEach((street, i) => {
    const [narrowest, shortest] = street.every ? [3, 25] : [6, 40];
    if (!street.path && street.width < narrowest) return;
    const { p } = street;
    const run = [0];
    for (let j = 2; j + 1 < p.length; j += 2)
      run.push(run[run.length - 1] + Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]));
    const length = run[run.length - 1];
    if (length < shortest) return;
    const probe = { street, run } as Block;
    const add = (
      k: number,
      from: number,
      to: number,
      open: Block['open'],
      may: Block['may'],
      cross: Block['cross'],
    ) => {
      const [x, z] = along(street, run, (from + to) / 2);
      const id = (street.id ?? i) * 1000 + k;
      out.push({ id, street, run, from, to, open, may, cross, x, z, r: (to - from) / 2 + street.width });
    };
    if (street.path) {
      // Only what is clear of every carriageway is walked: there is no light for whoever would cross one here.
      const clear = (d: number) => {
        const at = place(probe, d, 0);
        return !shut(at.x, at.z) && [false, true].every((beside) => !onRoad(at.x, at.z, street, at.dx, at.dz, beside));
      };
      for (let from = 1, k = 0; from < length - 1; from += 2) {
        if (!clear(from)) continue;
        let to = from;
        while (to + 2 < length && clear(to + 2)) to += 2;
        if (to - from >= 10) add(k++, from, to, [false, false], [undefined, undefined], [false, false]);
        from = to;
      }
      return;
    }
    // Where the street is cut: its two ends, every light and painted zebra, and in between so that no walk is much over
    // 150 m. Where the zebras are not known, people cross at every cut.
    const painted = street.zebras;
    type Mark = { d: number; may?: (time: number) => boolean; cross: boolean; paint?: boolean };
    const within = (d: number, margin: number) => Math.min(length - margin, Math.max(margin, d));
    const lit = street.lights ?? [];
    // A painted crossing belongs to the nearest light within 30 m; a light that gets none keeps a crossing of its own.
    const paint = (painted ?? []).map((d) => ({
      d,
      light: lit.filter((l) => Math.abs(l.at - d) < 30).sort((a, b) => Math.abs(a.at - d) - Math.abs(b.at - d))[0],
    }));
    const known: Mark[] = [
      ...paint.map(({ d, light }) => ({ d: within(d, 1), may: light?.may, cross: true, paint: true })),
      ...lit
        .filter((l) => !paint.some((p) => p.light === l))
        .map((l) => ({ d: within(l.at, MARGIN), may: l.may, cross: true })),
    ];
    const cuts = [{ d: MARGIN, cross: !painted }, ...known, { d: length - MARGIN, cross: !painted }];
    const marks: Mark[] = [];
    for (const next of cuts.sort((a, b) => a.d - b.d) as Mark[]) {
      const last = marks.at(-1);
      // Two crossings a few steps apart are one, where the paint is. A mere cut is left alone: taken into the paint,
      // the cut at one end and then the other would leave a short street without anybody.
      if (last && next.d - last.d < 15 && last.cross && next.cross) {
        last.may ??= next.may;
        if (next.paint && !last.paint) Object.assign(last, { d: next.d, paint: true });
        continue;
      }
      if (last) {
        const pieces = Math.max(1, Math.round((next.d - last.d) / 150));
        const from = last.d;
        for (let k = 1; k < pieces; k++) marks.push({ d: from + ((next.d - from) * k) / pieces, cross: !painted });
      }
      marks.push({ ...next });
    }
    const count = marks.length - 1;
    const half = street.width / 2;
    // A zebra that would lie inside a junction, or whose waiting people would stand on the crossing road, moves along
    // until both are clear of it. Paint stays where it is.
    const ends = marks.map(({ d, paint }, k) => {
      for (let tries = 0; !paint && tries < 12; tries++, d += k === count ? -2 : 2)
        if (
          ![-half - 1.5, -half, 0, half, half + 1.5].some((s) => {
            const at = place(probe, d, s);
            return onRoad(at.x, at.z, street, at.dx, at.dz, false);
          })
        )
          break;
      return d;
    });
    for (let k = 0; k < count; k++) {
      const [from, to] = [ends[k], ends[k + 1]];
      // All of it lies in junctions.
      if (to - from < 5) continue;
      // Two carriageways side by side, say: the pavement between them would be in the other one.
      const open = [1, -1].map((side) => {
        let taken = 0;
        let all = 0;
        for (let d = from; d <= to; d += 5, all++) {
          const at = place(probe, d, side * (half + 1.5));
          if (onRoad(at.x, at.z, street, at.dx, at.dz, true)) taken++;
        }
        return taken <= all / 20;
      }) as Block['open'];
      add(k, from, to, open, [marks[k].may, marks[k + 1].may], [marks[k].cross, marks[k + 1].cross]);
    }
  });
  return out;
}

/** A bus stop halfway along every third block, on one side. */
export const busStop = (b: Block) => (b.id % 3 === 0 ? { d: (b.from + b.to) / 2, side: 1 } : undefined);

/** `busy`: twice as many, for the streets round a bazaar. */
export function walkers(b: Block, busy = false): Walker[] {
  const { width, path } = b.street;
  const both = b.open[0] && b.open[1];
  if (!path && !b.open[0] && !b.open[1]) return [];
  // With one pavement only, half as many, who walk up and down it without crossing; on a path of their own, the same.
  const per = path || width < 9 ? 40 : 18;
  const count = Math.round(((b.to - b.from) / per) * (both || path ? 1 : 0.5) * (busy ? 2 : 1));
  return Array.from({ length: count }, (_, i) => {
    const id = b.id * 64 + i;
    // Every third walks beside the one before: the same round, so they come, wait and leave together.
    const beside = i % 3 === 1;
    const rnd = random(beside ? id - 1 : id);
    const speed = 1 + rnd() * 0.5;
    // Who walk in pairs keep nearer the middle of the pavement, so that the second has room beside them.
    const off = width / 2 + 1.1 + rnd() * (i % 3 < 2 ? 0.55 : 0.9);
    const forward = rnd() < 0.5;
    const phase = rnd() * 3600;
    const legs: Leg[] = [];
    let t = 0;
    const leg = (seconds: number, d0: number, d1: number, s0: number, s1: number) => {
      if (seconds <= 0) return;
      t += seconds;
      legs.push({ end: t, d0, d1, s0, s1 });
    };
    const walk = (d0: number, d1: number, s: number) => {
      const stop = path ? undefined : busStop(b);
      if (stop && Math.sign(s) === stop.side && rnd() < 0.6) {
        leg(Math.abs(stop.d - d0) / speed, d0, stop.d, s, s);
        leg(20 + rnd() * 60, stop.d, stop.d, s, s);
        leg(Math.abs(d1 - stop.d) / speed, stop.d, d1, s, s);
      } else leg(Math.abs(d1 - d0) / speed, d0, d1, s, s);
    };
    const cross = (end: 'from' | 'to', s: number) => {
      const d = b[end];
      const may = b.may[end === 'to' ? 1 : 0];
      const at = t - phase + (may ? 0 : (b.id + (end === 'to' ? 1 : 0)) * 17);
      // Those who had to stand set off a moment after the light, not all at once.
      let wait = 0;
      if (may) {
        // The light is asked, half a second at a time: its cycle is its own business.
        while (wait < LIGHT.cycle && !(may(at + wait) && may(at + wait + 2))) wait += 0.5;
        if (wait) wait += rnd() * 2;
      } else if (mod(at, LIGHT.cycle) >= LIGHT.start - 1) wait = LIGHT.cycle - mod(at, LIGHT.cycle) + 0.2 + rnd() * 2;
      leg(wait, d, d, s, s);
      leg((2 * off) / speed, d, d, s, -s);
    };
    const [first, last] = forward ? (['from', 'to'] as const) : (['to', 'from'] as const);
    const crosses = (end: 'from' | 'to') => both && b.cross[end === 'to' ? 1 : 0];
    // Where only one end has a crossing, the round starts at the other.
    const [here, there] = crosses(last) || !crosses(first) ? [first, last] : [last, first];
    // On a path: somewhere across its width, not beside it. Where nobody can cross, each pavement has its own people.
    const stays = !crosses(here) && !crosses(there);
    const side = b.open[0] && (!both || !stays || forward) ? off : -off;
    const near = path ? off - width / 2 - 1.55 : side;
    const rest = (d: number, s: number) => leg(5 + rnd() * 20, d, d, s, s);
    walk(b[here], b[there], near);
    if (!crosses(there)) {
      rest(b[there], near);
      walk(b[there], b[here], near);
    } else {
      cross(there, near);
      walk(b[there], b[here], -near);
      if (crosses(here)) cross(here, -near);
      else {
        // There and back over the one crossing.
        rest(b[here], -near);
        walk(b[here], b[there], -near);
        cross(there, -near);
        walk(b[there], b[here], near);
      }
    }
    // A rest, so that the round takes a whole number of light cycles and repeats exactly.
    const period = Math.ceil((t + 1) / LIGHT.cycle) * LIGHT.cycle;
    leg(period - t, b[here], b[here], near, near);
    const phone = rnd() < 0.25;
    return { id, block: b, legs, period, phase, phone: phone && !beside, rank: rnd(), beside: beside ? 0.65 : 0 };
  });
}

export function walkerAt(w: Walker, time: number): Step {
  const t = mod(time + w.phase, w.period);
  let i = 0;
  while (i < w.legs.length - 1 && w.legs[i].end <= t) i++;
  const l = w.legs[i];
  const begin = i ? w.legs[i - 1].end : 0;
  const f = (t - begin) / (l.end - begin);
  const s = l.s0 + (l.s1 - l.s0) * f + w.beside;
  const at = place(w.block, l.d0 + (l.d1 - l.d0) * f, s);
  const ahead = Math.sign(l.d1 - l.d0);
  // Across the street, or, when standing, facing it: the next crossing or the bus.
  const aside = Math.sign(l.s1 - l.s0) || (ahead ? 0 : -Math.sign(s));
  return {
    x: at.x,
    z: at.z,
    yaw: Math.atan2(at.dx * ahead - at.dz * aside, at.dz * ahead + at.dx * aside),
    speed: (Math.abs(l.d1 - l.d0) + Math.abs(l.s1 - l.s0)) / (l.end - begin),
  };
}

/** Share of the people who are out at an hour of the day, 0..24 in Tashkent. */
const BY_HOUR = [6, 3, 2, 2, 4, 12, 35, 75, 100, 70, 60, 65, 85, 80, 60, 60, 70, 90, 100, 95, 80, 55, 30, 15];
export function share(hour: number, day: Day = 'work'): number {
  const now = mod(hour, 24);
  // On a day off the morning starts later: up to an hour and a half between 05:00 and 11:00, without a jump.
  const late = day === 'weekend' ? Math.max(0, Math.min(1, (now - 5) / 2, (11 - now) / 2)) * 1.5 : 0;
  const at = now - late;
  const i = Math.floor(at);
  const usual = (BY_HOUR[i] + (BY_HOUR[(i + 1) % 24] - BY_HOUR[i]) * (at - i)) / 100;
  // On a holiday everybody who can is out.
  return day === 'feast' && now >= 9 && now < 23 ? Math.min(1, usual * 1.4) : usual;
}

export type Day = 'work' | 'friday' | 'weekend' | 'feast';
/** The fixed holidays, month and day. */
const HOLIDAYS = ['01-01', '03-08', '03-21', '05-09', '09-01', '10-01', '12-08'];
// shortcut: the two hayits by the expected new moon, to the end of 2028; the announced day may differ by one. Add years.
const HAYITS = ['2027-03-10', '2027-05-17', '2028-02-27', '2028-05-05'];

/** What kind of day it is in Tashkent. */
export function dayOf(ms: number): Day {
  const local = new Date(ms + 5 * 3_600_000);
  const date = local.toISOString().slice(0, 10);
  if (HOLIDAYS.includes(date.slice(5)) || HAYITS.includes(date)) return 'feast';
  const weekday = local.getUTCDay();
  return weekday === 5 ? 'friday' : weekday === 0 || weekday === 6 ? 'weekend' : 'work';
}
/** Tashkent is five hours ahead of UTC all year. */
export const tashkentHour = (ms: number) => mod(ms / 3_600_000 + 5, 24);
