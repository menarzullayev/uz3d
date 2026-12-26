/**
 * The play rules of one server: who has how much, who is on which job. No network and no clock of its own:
 * the game server calls it, gives it the cars it has accepted and the wall time, and sends what comes back.
 */
import { type Book, newBook, openWallet, type Row } from './ledger.ts';
import { newProgress, type Progress } from './level.ts';
import type { PlayCommand, PlayEvent } from './messages.ts';
import { me, reward, type XpEntry } from './reward.ts';
import { nearest, type Road, roadGraph, wayBetween } from './roads.ts';
import { acceptTaxi, type Car, cancelTaxi, offerTaxi, stepTaxi, type TaxiJob, taxiLive, taxiReward } from './taxi.ts';

/** A new offer comes no sooner than this, so asking cannot be used to shop for the best fare. */
const BETWEEN_OFFERS = 5000;

/** What a player brings back from the database. */
export interface Saved {
  balance: number;
  progress: Progress;
}
/** What has to be stored after something was paid or a job ended. */
export interface Change {
  player: string;
  /** game.wallet_entry */
  rows: Row[];
  /** game.xp_entry */
  xp?: XpEntry;
  /** game.job_order */
  job: TaxiJob;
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
  job?: TaxiJob;
}

export function createPlay(o: PlayOptions) {
  const graph = roadGraph(o.roads);
  const book: Book = newBook();
  const seats = new Map<number, Seat>();
  /** By player, so that leaving and coming back does not skip the wait. */
  const nextOffer = new Map<string, number>();

  const report = (seat: Seat, job: TaxiJob, now: number): PlayEvent => {
    const target = job.state === 'picked_up' || job.state === 'done' ? job.dropoff : job.pickup;
    const way = taxiLive(job)
      ? wayBetween(graph, nearest(graph, seat.car.x, seat.car.z), nearest(graph, ...target))
      : undefined;
    return {
      type: 'job',
      kind: 'taxi',
      state: job.state,
      target,
      route: way?.line.map((v) => Math.round(v * 10) / 10) ?? [],
      fare: job.fare,
      secondsLeft: taxiLive(job) ? Math.max(0, Math.round((job.deadline - now) / 1000)) : 0,
      rating: job.rating,
      tip: job.tip,
      why: job.why,
    };
  };

  const ended = (id: number, seat: Seat, job: TaxiJob, now: number) => {
    const paid = job.state === 'done' ? reward(book, seat.progress, taxiReward(job, seat.player), now) : undefined;
    o.store?.({ player: seat.player, rows: paid?.rows ?? [], xp: paid?.xp, job });
    o.send(id, [report(seat, job, now), ...(paid?.events ?? [])]);
  };

  return {
    /** False when this player is already in: one wallet, one seat. */
    join(id: number, player: string, car: Car, saved?: Saved): boolean {
      if (seats.has(id) || book.balances.has(player)) return false;
      openWallet(book, player, saved?.balance);
      seats.set(id, { player, car, progress: saved?.progress ?? newProgress() });
      return true;
    },
    leave(id: number) {
      const seat = seats.get(id);
      if (!seat) return;
      if (seat.job && cancelTaxi(seat.job)) o.store?.({ player: seat.player, rows: [], job: seat.job });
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
        const running = job && taxiLive(job) ? [report(seat, job, now)] : [];
        return o.send(id, [me(book, seat.progress, seat.player), ...running]);
      }
      if (cmd.do === 'ask') {
        if (job && taxiLive(job)) return refuse('busy');
        if (now < (nextOffer.get(seat.player) ?? 0)) return refuse('wait');
        nextOffer.set(seat.player, now + BETWEEN_OFFERS);
        seat.job = offerTaxi(o.newId(), seat.car, graph, o.random, now);
        return seat.job ? o.send(id, [report(seat, seat.job, now)]) : refuse('no-ride-here');
      }
      if (cmd.do === 'accept') {
        if (!job || !acceptTaxi(job, seat.car, now)) return refuse('no-offer');
        return o.send(id, [report(seat, job, now)]);
      }
      if (!job || !cancelTaxi(job)) return refuse('no-job');
      ended(id, seat, job, now);
    },
    /** Call every server tick with the wall time in ms. */
    tick(now: number) {
      for (const [id, seat] of seats) {
        const { job } = seat;
        if (!job || !taxiLive(job) || !stepTaxi(job, seat.car, now)) continue;
        if (taxiLive(job)) o.send(id, [report(seat, job, now)]);
        else ended(id, seat, job, now);
      }
    },
  };
}
