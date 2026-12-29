// Street races in the open city: a lobby, a grid, gates judged from the places the server has accepted, times. Nothing a
// client says counts. The tracks, and what a win is worth, are team play's: it hands both over through the `race` service.
import { randomUUID } from 'node:crypto';
import { RACE_PLACES, type RaceNews } from '@uz3d/core';
import { encodeGhost, GHOST, type GhostAt } from '@uz3d/core/ghost';
import { VEHICLES } from '@uz3d/core/physics/vehicles';
import type { GameCtx, GameFeature, Player } from '../feature.ts';
import { raceStore } from './store.ts';

export interface Gate {
  x: number;
  y: number;
  z: number;
  /** Radians, as a car's yaw: the way through. */
  heading: number;
  /** m, the whole of it. */
  width: number;
}
export interface Track {
  code: string;
  /** A circuit ends where it starts, `laps` times over; a sprint ends at its last gate. */
  kind: 'circuit' | 'sprint';
  laps: number;
  /** The first is the start line. */
  gates: Gate[];
}
/** A finish that counts, told once. */
export interface Finish {
  /** The body's number. */
  id: number;
  /** The account. */
  player: string;
  /** Never the same for two races: what is paid for it is paid once. */
  race: string;
  track: string;
  ms: number;
  place: number;
  /** How many have passed a gate: a car only left on the grid, or driven a few metres, is no rival. */
  entrants: number;
}

declare module '../feature.ts' {
  interface GameServices {
    race: {
      add(tracks: readonly Track[]): void;
      onFinish(f: (finish: Finish) => void): void;
      /**
       * Racing, past the lobby: on the course and still getting on. Only then is what the street forbids what a race
       * is, or joining one and driving elsewhere would be a licence for that.
       */
      racing(account: string): boolean;
    };
  }
}

export const RULES = {
  lobbyMs: 30_000,
  /** The lobby closes and the cars are put on the grid this long before the start. */
  gridMs: 5000,
  /** For this long after that, what the page last claimed from elsewhere may still arrive: it is only put back. */
  settleMs: 1000,
  /** This long before the start nothing more is saved up to move with, however long the car has been silent. */
  readyMs: 1000,
  /** One joins no farther than this from the start line: a race is not a way to travel, m. */
  near: 100,
  /** The grid: this far behind the line, rows this far apart, this far to either side, m. */
  behind: 4,
  row: 6,
  side: 2.5,
  /** A car on the grid is put back past this, m. */
  still: 2,
  /** A gate is passed within this height of it, m. */
  height: 6,
  /**
   * A longer step than this between two looks is not driving: the time does not count, m.
   * shortcut: a line that stalls for over a second at speed loses its time too; judge by the inputs' own times then.
   */
  jump: 60,
  /** The most a car on the grid may have saved up to move with at once, m. */
  saved: 5,
  /** A car back from a lost line farther than this from where it goes on is put there, m. */
  stray: 10,
  /** Racing is getting nearer the next gate by `gain` m every `stall` ms: a street may bend away for a while. */
  gain: 20,
  stall: 20_000,
  /** Who drops out of the line may come back for this long. */
  awayMs: 60_000,
  /** A race is over after the time it takes at this speed, m/s, and a little more. */
  slowest: 8,
  spareMs: 30_000,
  newsMs: 500,
};

/** No car is faster than this, m/s: an average above it over a whole track is not driving. */
const FASTEST = Math.max(...Object.values(VEHICLES).map((v) => v.top)) / 3.6;

interface Racer {
  account: string;
  id: number;
  /** Nothing while the line is down. */
  player?: Player;
  gone: number;
  slot: number;
  lap: number;
  /** The gate to pass next. */
  gate: number;
  passed: number;
  /** When they last got on towards the next gate, and how near to it they have been, m. */
  since: number;
  best: number;
  /** Where and when last looked at. */
  x: number;
  z: number;
  t: number;
  ms?: number;
  out?: 'left' | 'early' | 'time';
  counts: boolean;
  /** Where the car was, for the ghost. */
  path: GhostAt[];
}
interface Race {
  id: string;
  track: Track;
  state: 'open' | 'grid' | 'run';
  startAt: number;
  gridAt: number;
  endAt: number;
  finished: number;
  racers: Racer[];
  news: number;
  changed: boolean;
}

/** Where on the gate a step from `a` to `b` goes through it the right way, 0..1 along the step; nothing when it does not. */
export function crossing(g: Gate, a: { x: number; z: number }, b: { x: number; z: number }) {
  const [fx, fz] = [Math.sin(g.heading), Math.cos(g.heading)];
  const before = (a.x - g.x) * fx + (a.z - g.z) * fz;
  const after = (b.x - g.x) * fx + (b.z - g.z) * fz;
  if (!(before < 0 && after >= 0)) return;
  const k = before / (before - after);
  const across = (a.x + (b.x - a.x) * k - g.x) * fz - (a.z + (b.z - a.z) * k - g.z) * fx;
  return Math.abs(across) <= g.width / 2 ? k : undefined;
}

function length({ gates, kind, laps }: Track) {
  let m = 0;
  for (let i = 1; i < gates.length; i++) m += Math.hypot(gates[i]!.x - gates[i - 1]!.x, gates[i]!.z - gates[i - 1]!.z);
  if (kind === 'sprint') return m;
  const last = gates.at(-1)!;
  return (m + Math.hypot(gates[0]!.x - last.x, gates[0]!.z - last.z)) * laps;
}

/** The place of a grid slot: two cars to a row, behind the start line. */
function slotPlace(track: Track, slot: number) {
  const g = track.gates[0]!;
  const [fx, fz] = [Math.sin(g.heading), Math.cos(g.heading)];
  const back = RULES.behind + Math.floor(slot / 2) * RULES.row;
  const side = slot % 2 ? -RULES.side : RULES.side;
  return { x: g.x - fx * back + fz * side, y: g.y, z: g.z - fz * back - fx * side, yaw: g.heading };
}

export function raceFeature(rules: Partial<typeof RULES> = {}, url = process.env.DATABASE_URL): GameFeature {
  const o = { ...RULES, ...rules };
  // without a database races are run, and no time is kept
  let store: ReturnType<typeof raceStore> | undefined;
  const writing = new Set<Promise<void>>();
  const tracks = new Map<string, Track>();
  const listeners: ((f: Finish) => void)[] = [];
  /** By track: one race at a time on each. */
  const races = new Map<string, Race>();
  /** By account: nobody is in two. */
  const racing = new Map<string, Race>();
  let ctx: GameCtx;
  let weekAt = 0;

  const racerOf = (r: Race | undefined, account: string) => r?.racers.find((c) => c.account === account && !c.out);
  const tell = (c: Racer, news: RaceNews) => void (c.player && ctx.say(c.id, news));
  const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
  const refuse = (p: Player, code: string) =>
    void ctx.say(p.body.id, { type: 'play', events: [{ type: 'refused', code }] });
  /** In a car of one's own, near enough the start. */
  const ready = ({ body: b }: Player, t: Track) =>
    !b.car &&
    !b.held &&
    b.look.model.startsWith('car-') &&
    Math.hypot(b.x - t.gates[0]!.x, b.z - t.gates[0]!.z) <= o.near;

  /** Where a racer goes on from: the last gate passed, else its place on the grid. */
  function resume(r: Race, c: Racer) {
    const g = r.track.gates[(c.gate + r.track.gates.length - 1) % r.track.gates.length]!;
    return c.passed ? { x: g.x, y: g.y, z: g.z, yaw: g.heading } : slotPlace(r.track, c.slot);
  }

  /** No farther from where they go on from than the next gate is, and a little more. */
  const onCourse = (r: Race, c: Racer, at: { x: number; z: number }) => {
    const from = resume(r, c);
    return apart(at, from) <= apart(r.track.gates[c.gate]!, from) + o.near;
  };

  function inRace(account: string) {
    const r = racing.get(account);
    const c = racerOf(r, account);
    if (!r || !c || r.state === 'open') return false;
    return ctx.now() - c.since <= o.stall && onCourse(r, c, c);
  }

  function lobby(r: Race) {
    const ids = r.racers.map((c) => c.id);
    for (const c of r.racers) tell(c, { type: 'race', track: r.track.code, state: 'open', startAt: r.startAt, ids });
  }

  function gridWord(r: Race, c: Racer) {
    const at = slotPlace(r.track, c.slot);
    tell(c, { type: 'race', track: r.track.code, state: 'grid', startAt: r.startAt, slot: c.slot, ...at });
  }

  /** The leader first: who has finished by time, then by gates passed, then by how near the next one is. */
  function order(r: Race) {
    const left = (c: Racer) => Math.hypot(r.track.gates[c.gate]!.x - c.x, r.track.gates[c.gate]!.z - c.z);
    return r.racers
      .filter((c) => !c.out)
      .sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || b.passed - a.passed || left(a) - left(b))
      .map((c) => c.id);
  }

  function runWord(r: Race, c: Racer, ids = order(r)) {
    tell(c, { type: 'race', track: r.track.code, state: 'run', lap: c.lap, gate: c.gate, order: ids });
  }

  function out(r: Race, c: Racer, why: NonNullable<Racer['out']>) {
    c.out = why;
    r.changed = true;
    racing.delete(c.account);
    tell(c, { type: 'race', track: r.track.code, state: 'out', why });
  }

  function quit(r: Race, c: Racer) {
    if (r.state !== 'open') return out(r, c, 'left');
    tell(c, { type: 'race', track: r.track.code, state: 'out', why: 'left' });
    r.racers.splice(r.racers.indexOf(c), 1);
    racing.delete(c.account);
    if (r.racers.length) lobby(r);
    else races.delete(r.track.code);
  }

  function join(p: Player, code: string) {
    const now = ctx.now();
    const b = p.body;
    if (racing.has(p.account)) return refuse(p, 'race-in');
    const track = tracks.get(code);
    if (!track) return refuse(p, 'race-unknown');
    if (b.car || b.held || !b.look.model.startsWith('car-')) return refuse(p, 'race-car');
    if (!ready(p, track)) return refuse(p, 'race-far');
    let r = races.get(code);
    if (r && r.state !== 'open') return refuse(p, 'race-started');
    if (r && r.racers.length >= RACE_PLACES) return refuse(p, 'race-full');
    if (!r) {
      r = {
        id: randomUUID(),
        track,
        state: 'open',
        startAt: now + o.lobbyMs,
        gridAt: 0,
        endAt: 0,
        finished: 0,
        racers: [],
        news: 0,
        changed: true,
      };
      races.set(code, r);
    }
    r.racers.push({
      account: p.account,
      id: b.id,
      player: p,
      gone: 0,
      slot: 0,
      lap: 1,
      gate: 1,
      passed: 0,
      since: 0,
      best: Infinity,
      x: b.x,
      z: b.z,
      t: now,
      counts: true,
      path: [],
    });
    racing.set(p.account, r);
    lobby(r);
  }

  function toGrid(r: Race, now: number) {
    // who has walked or driven off meanwhile is not fetched back: a race is not a way to travel
    for (const c of [...r.racers]) if (!c.player || !ready(c.player, r.track)) quit(r, c);
    if (!r.racers.length) return;
    r.state = 'grid';
    r.gridAt = now;
    r.endAt = r.startAt + (length(r.track) / o.slowest) * 1000 + o.spareMs;
    for (const [slot, c] of r.racers.entries()) {
      c.slot = slot;
      const at = slotPlace(r.track, slot);
      if (c.player) ctx.world.put(c.player.body, at);
      [c.x, c.z, c.t] = [at.x, at.z, r.startAt];
      c.since = r.startAt;
      gridWord(r, c);
    }
  }

  /** Before the start the car stays on its place; past the line it is out. */
  function hold(r: Race, c: Racer, p: Player, now: number) {
    const b = p.body;
    // silent on the grid and then far ahead: nothing saved up is taken past the start. On foot too: one gets back in
    b.metres = Math.min(b.metres, o.saved);
    if (now >= r.startAt - o.readyMs) b.still = true;
    if (b.car || b.held) return;
    const g = r.track.gates[0]!;
    const ahead = (b.x - g.x) * Math.sin(g.heading) + (b.z - g.z) * Math.cos(g.heading);
    if (ahead > 0 && now >= r.gridAt + o.settleMs) return out(r, c, 'early');
    const at = slotPlace(r.track, c.slot);
    if (Math.hypot(b.x - at.x, b.z - at.z) > o.still) ctx.world.put(b, at);
  }

  function pass(r: Race, c: Racer, at: number) {
    c.passed++;
    c.since = at;
    c.best = Infinity;
    r.changed = true;
    const n = r.track.gates.length;
    const lapDone = c.gate === (r.track.kind === 'circuit' ? 0 : n - 1);
    if (lapDone && c.lap >= (r.track.kind === 'circuit' ? r.track.laps : 1)) {
      const ms = Math.max(0, Math.round(at - r.startAt));
      // a time that was not driven is no time: it takes no place, and nobody is shown it
      if (!c.counts || length(r.track) / (ms / 1000) > FASTEST) return out(r, c, 'time');
      c.ms = ms;
      return;
    }
    if (lapDone) c.lap++;
    c.gate = (c.gate + 1) % n;
  }

  function finish(r: Race, c: Racer & { ms: number }) {
    // over at once: one may join a race on another track while the others are still driving this one
    racing.delete(c.account);
    const place = ++r.finished;
    tell(c, { type: 'race', track: r.track.code, state: 'done', ms: c.ms, place });
    const word = {
      id: c.id,
      player: c.account,
      race: r.id,
      track: r.track.code,
      ms: c.ms,
      place,
      entrants: r.racers.filter((q) => q.passed > 0).length,
    };
    for (const f of listeners) {
      try {
        f(word);
      } catch (e) {
        console.error('race: a listener failed,', e);
      }
    }
    if (!store) return;
    const kept = encodeGhost(r.track.gates[0]!, c.path)
      .then((ghost) => store!.keep(r.track, word, ghost))
      // told again, with what it beat
      .then((best) => {
        if (best) tell(c, { type: 'race', track: r.track.code, state: 'done', ms: c.ms, place, best });
      })
      .catch((e: Error) => console.error('race: a time was not kept,', e.message))
      .finally(() => writing.delete(kept));
    writing.add(kept);
  }

  function drive(r: Race, c: Racer, p: Player, now: number) {
    const b = p.body;
    if (Math.hypot(b.x - c.x, b.z - c.z) > o.jump) c.counts = false;
    const sample = Math.min(GHOST.most, Math.floor(((now - r.startAt) * GHOST.hz) / 1000) + 1);
    while (c.path.length < sample) c.path.push({ x: b.x, z: b.z, yaw: b.yaw });
    // on foot or riding nothing is passed; one step may go through two gates
    for (let passed = 0; !b.car && !b.held && !c.out && c.ms === undefined && passed < r.track.gates.length; passed++) {
      const g = r.track.gates[c.gate]!;
      const k = crossing(g, c, b);
      if (k === undefined || Math.abs(b.y - g.y) > o.height) break;
      pass(r, c, c.t + k * (now - c.t));
    }
    [c.x, c.z, c.t] = [b.x, b.z, now];
    const left = apart(r.track.gates[c.gate]!, c);
    if (left <= c.best - o.gain) [c.best, c.since] = [left, now];
  }

  function end(r: Race) {
    for (const c of r.racers) if (!c.out && c.ms === undefined) out(r, c, 'time');
    const list = [...r.racers]
      .sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity))
      .map((c) => ({ id: c.id, ms: c.ms ?? null }));
    for (const c of r.racers) {
      if (c.out === 'left') continue;
      if (racing.get(c.account) === r) racing.delete(c.account);
      tell(c, { type: 'race', track: r.track.code, state: 'results', list });
    }
    races.delete(r.track.code);
  }

  function step(r: Race, now: number) {
    if (r.state === 'open') {
      if (now >= r.startAt - o.gridMs) toGrid(r, now);
      return;
    }
    // two may cross the line between two looks: the places go by their times, not by who is looked at first
    const arrived: (Racer & { ms: number })[] = [];
    for (const c of r.racers) {
      if (c.out || c.ms !== undefined) continue;
      if (!c.player) {
        if (now - c.gone > o.awayMs) out(r, c, 'left');
      } else if (r.state === 'grid' && now < r.startAt) hold(r, c, c.player, now);
      else {
        drive(r, c, c.player, now);
        if (c.ms !== undefined) arrived.push(c as Racer & { ms: number });
      }
    }
    for (const c of arrived.sort((a, b) => a.ms - b.ms)) finish(r, c);
    if (r.state === 'grid' && now >= r.startAt) r.state = 'run';
    if (r.state === 'run' && r.changed && now - r.news >= o.newsMs) {
      r.changed = false;
      r.news = now;
      const ids = order(r);
      for (const c of r.racers) if (!c.out) runWord(r, c, ids);
    }
    if (now >= r.endAt || r.racers.every((c) => c.out || c.ms !== undefined)) end(r);
  }

  return {
    name: 'race',
    // where a racer comes back is said after where the save says
    after: ['save'],
    start(c) {
      ctx = c;
      if (url) store = raceStore(url);
      c.provide('race', {
        add(list) {
          for (const t of list) {
            const whole = Number.isInteger(t.laps) && t.laps >= 1;
            // a sprint of two gates is a start and a finish: nobody would have passed one when the winner is told of
            const few = t.gates.length < (t.kind === 'sprint' ? 3 : 2);
            if (t.code.length > 40 || few || !whole || t.gates.some((g) => !(g.width > 0)))
              throw new Error(`not a track: ${t.code}`);
            tracks.set(t.code, t);
          }
        },
        onFinish: (f) => void listeners.push(f),
        racing: inRace,
      });
    },
    async spawn(who) {
      const r = racing.get(who.account);
      const c = racerOf(r, who.account);
      if (!r || !c || r.state === 'open') return;
      const at = resume(r, c);
      return [at.x, at.y, at.z, at.yaw];
    },
    join(p) {
      const r = racing.get(p.account);
      const c = racerOf(r, p.account);
      if (!r || !c) return;
      // whatever else said where to appear (a friend's link), a racer goes on from where the race has them
      const at = resume(r, c);
      if (r.state !== 'open' && Math.hypot(p.body.x - at.x, p.body.z - at.z) > o.stray) {
        ctx.world.put(p.body, at);
        // put back: getting on counts from there
        c.best = apart(r.track.gates[c.gate]!, at);
      }
      // the time the line was down is not time they stood still
      if (!c.player) c.since += ctx.now() - c.gone;
      // also when the old line is still up: the new one takes the race over
      Object.assign(c, { player: p, id: p.body.id, x: p.body.x, z: p.body.z, t: Math.max(ctx.now(), r.startAt) });
      r.changed = true;
      if (r.state === 'open') return lobby(r);
      gridWord(r, c);
      if (r.state === 'run') runWord(r, c);
    },
    leave(p) {
      const r = racing.get(p.account);
      const c = racerOf(r, p.account);
      if (!r || !c || c.player !== p) return;
      if (r.state === 'open') return quit(r, c);
      // from far off the course a lost line would be a quick way back: there is none from there
      if (!onCourse(r, c, p.body)) return out(r, c, 'left');
      c.player = undefined;
      c.gone = ctx.now();
    },
    message(p, m) {
      if (m.type !== 'race') return false;
      const r = racing.get(p.account);
      const c = racerOf(r, p.account);
      if (m.do === 'join') join(p, m.track);
      else if (r && c) quit(r, c);
      return true;
    },
    async stop() {
      await Promise.all(writing);
      await store?.end();
    },
    tick() {
      const now = ctx.now();
      // the week's track and the prizes of weeks that are over: at the start, then every ten minutes
      if (store && tracks.size && now >= weekAt) {
        weekAt = now + 600_000;
        const done: Promise<void> = store
          .week([...tracks.values()])
          .catch((e: Error) => console.error('race: the week was not written,', e.message))
          .finally(() => writing.delete(done));
        writing.add(done);
      }
      for (const r of races.values()) step(r, now);
    },
  };
}

export default raceFeature();
