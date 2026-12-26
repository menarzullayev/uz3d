/**
 * The play rules of one server: who has how much, who is on which job. No network and no clock of its own:
 * the game server calls it, gives it the cars it has accepted and the wall time, and sends what comes back.
 */

import {
  type Album,
  discover,
  foundReward,
  gatesReward,
  inView,
  newAlbum,
  PLACES,
  photoReward,
  warmth,
} from './explore.ts';
import {
  acceptJob,
  type Car,
  cancelJob,
  driven,
  type Job,
  jobLive,
  jobReward,
  offerJob,
  type Sighting,
  sighting,
  stepJob,
} from './jobs.ts';
import { type Book, newBook, openWallet, type Row } from './ledger.ts';
import { newProgress, type Progress } from './level.ts';
import type { PlayCommand, PlayEvent } from './messages.ts';
import { me, type Reward, reward, type XpEntry } from './reward.ts';
import { nearest, type Road, roadGraph, wayBetween } from './roads.ts';

/** A new offer comes no sooner than this, so asking cannot be used to shop for the best fare. */
const BETWEEN_OFFERS = 5000;

/** What a player brings back from the database. */
export interface Saved {
  balance: number;
  progress: Progress;
  /** game.discovery: codes of the places found and photographed. */
  album?: { found: string[]; photos: string[] };
}
/** What has to be stored after something was paid or a job ended. */
export interface Change {
  player: string;
  /** game.wallet_entry */
  rows: Row[];
  /** game.xp_entry */
  xp?: XpEntry;
  /** game.job_order */
  job?: Job;
  /** A place found now (game.discovery). */
  found?: string;
  /** A place photographed for the first time. */
  photo?: string;
}
export interface PlayOptions {
  roads: Road[];
  send(id: number, events: PlayEvent[]): void;
  /** Must not throw: keep what could not be written and try again. */
  store?(change: Change): void;
  /** 0 up to 1. */
  random(): number;
  /** A uuid for every job. */
  newId(): string;
}
interface Seat {
  player: string;
  /** The live object the server keeps up to date. */
  car: Car;
  progress: Progress;
  album: Album;
  warm: number;
  /** Finding places counts only for a car that really drives there. */
  seen?: Sighting;
  job?: Job;
}

export function createPlay(o: PlayOptions) {
  const graph = roadGraph(o.roads);
  const book: Book = newBook();
  const seats = new Map<number, Seat>();
  /** By player, so that leaving and coming back does not skip the wait. */
  const nextOffer = new Map<string, number>();

  const report = (seat: Seat, job: Job, now: number): PlayEvent => {
    const target = job.state === 'picked_up' || job.state === 'done' ? job.dropoff : job.pickup;
    const way = jobLive(job)
      ? wayBetween(graph, nearest(graph, seat.car.x, seat.car.z), nearest(graph, ...target))
      : undefined;
    return {
      type: 'job',
      kind: job.kind,
      state: job.state,
      target,
      route: way?.line.map((v) => Math.round(v * 10) / 10) ?? [],
      fare: job.fare,
      secondsLeft: jobLive(job) ? Math.max(0, Math.round((job.deadline - now) / 1000)) : 0,
      ...(job.kind === 'delivery' ? { fragile: job.fragile, condition: Math.round(job.condition) } : {}),
      earned: job.earned,
      rating: job.rating,
      tip: job.tip,
      why: job.why,
    };
  };

  const albumOf = ({ album }: Seat): PlayEvent => ({
    type: 'album',
    places: PLACES.filter((p) => p.kind === 'sight' || album.found.has(p.code)).map((p) => ({
      code: p.code,
      x: Math.round(p.x),
      z: Math.round(p.z),
      found: album.found.has(p.code),
      photo: album.photos.has(p.code),
    })),
    gates: PLACES.filter((p) => p.kind === 'gate' && album.found.has(p.code)).length,
    gatesTotal: PLACES.filter((p) => p.kind === 'gate').length,
  });

  const pay = (seat: Seat, r: Reward, now: number, what: { found?: string; photo?: string }) => {
    const paid = reward(book, seat.progress, r, now);
    o.store?.({ player: seat.player, rows: paid.rows, xp: paid.xp, ...what });
    return paid.events;
  };

  const droveHere = (seat: Seat, now: number) => {
    seat.seen ??= sighting(seat.car, now);
    return driven(seat.seen, seat.car, now);
  };

  const explore = (id: number, seat: Seat, now: number) => {
    if (!droveHere(seat, now)) return;
    const events: PlayEvent[] = [];
    for (const place of discover(seat.album, seat.car)) {
      events.push({ type: 'found', code: place.code, x: Math.round(place.x), z: Math.round(place.z) });
      events.push(...pay(seat, foundReward(place, seat.player), now, { found: place.code }));
      const set = place.kind === 'gate' && gatesReward(seat.album, seat.player);
      if (set) events.push(...pay(seat, set, now, {}));
    }
    if (events.length) events.push(albumOf(seat));
    const warm = warmth(seat.album, seat.car);
    if (warm !== seat.warm) {
      seat.warm = warm;
      events.push({ type: 'warm', level: warm });
    }
    if (events.length) o.send(id, events);
  };

  const photograph = (id: number, seat: Seat, now: number) => {
    const place = droveHere(seat, now) ? inView(seat.album, seat.car) : undefined;
    if (!place) return o.send(id, [{ type: 'refused', code: 'nothing-to-shoot' }]);
    const first = !seat.album.photos.has(place.code);
    seat.album.photos.add(place.code);
    const paid = first ? pay(seat, photoReward(place, seat.player), now, { photo: place.code }) : [];
    // The picture's own message comes after the pay, so it is what stays on the screen.
    o.send(id, [...paid, { type: 'photo', code: place.code, first }, ...(first ? [albumOf(seat)] : [])]);
  };

  const ended = (id: number, seat: Seat, job: Job, now: number) => {
    const paid = job.state === 'done' ? reward(book, seat.progress, jobReward(job, seat.player), now) : undefined;
    o.store?.({ player: seat.player, rows: paid?.rows ?? [], xp: paid?.xp, job });
    o.send(id, [report(seat, job, now), ...(paid?.events ?? [])]);
  };

  return {
    /** False when this player is already in: one wallet, one seat. */
    join(id: number, player: string, car: Car, saved?: Saved): boolean {
      if (seats.has(id) || book.balances.has(player)) return false;
      openWallet(book, player, saved?.balance);
      const album = newAlbum(saved?.album);
      seats.set(id, { player, car, progress: saved?.progress ?? newProgress(), album, warm: 0 });
      return true;
    },
    leave(id: number) {
      const seat = seats.get(id);
      if (!seat) return;
      if (seat.job && cancelJob(seat.job)) o.store?.({ player: seat.player, rows: [], job: seat.job });
      book.balances.delete(seat.player);
      seats.delete(id);
    },
    command(id: number, cmd: PlayCommand, now: number) {
      const seat = seats.get(id);
      if (!seat) return;
      const refuse = (code: string) => o.send(id, [{ type: 'refused', code }]);
      const { job } = seat;
      if (cmd.type === 'me') {
        // A client that (re)connects forgets its job and hears it again here.
        const running = job && jobLive(job) ? [report(seat, job, now)] : [];
        return o.send(id, [me(book, seat.progress, seat.player), albumOf(seat), ...running]);
      }
      if (cmd.type === 'photo') return photograph(id, seat, now);
      if (cmd.do === 'ask') {
        if (job && jobLive(job)) return refuse('busy');
        if (now < (nextOffer.get(seat.player) ?? 0)) return refuse('wait');
        nextOffer.set(seat.player, now + BETWEEN_OFFERS);
        seat.job = offerJob(cmd.kind, o.newId(), seat.car, graph, o.random, now);
        return seat.job ? o.send(id, [report(seat, seat.job, now)]) : refuse('no-ride-here');
      }
      if (cmd.do === 'accept') {
        if (!job || !acceptJob(job, seat.car, now)) return refuse('no-offer');
        return o.send(id, [report(seat, job, now)]);
      }
      if (!job || !cancelJob(job)) return refuse('no-job');
      ended(id, seat, job, now);
    },
    /** Call every server tick with the wall time in ms. */
    tick(now: number) {
      for (const [id, seat] of seats) {
        explore(id, seat, now);
        const { job } = seat;
        if (!job || !jobLive(job) || !stepJob(job, seat.car, now)) continue;
        if (jobLive(job)) o.send(id, [report(seat, job, now)]);
        else ended(id, seat, job, now);
      }
    },
  };
}
