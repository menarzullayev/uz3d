/**
 * The economy played by made-up players, to see where money comes from and goes before real players find out.
 * Pays go through the same fares, rewards, ledger and estate as the game; only the driving is guessed.
 * Not exported from the index: nothing of the game needs it.
 */

import {
  BUSINESS,
  BUSINESS_KINDS,
  hire,
  openBusiness,
  orderSupplies,
  TRADE,
  type Traded,
  takeTill,
} from './business.ts';
import { DAILY_PRIZE } from './daily.ts';
import { foundReward, gatesReward, newAlbum, PLACES, photoReward } from './explore.ts';
import { FOOD } from './food.ts';
import {
  BUS,
  FRAGILE,
  fareFor,
  fuelFor,
  JOB,
  type Job,
  type JobKind,
  jobReward,
  PARCEL,
  RACE,
  TARIFF,
  TOUR,
  tipFor,
} from './jobs.ts';
import { type Book, newBook, openWallet, type Reason, transfer, worldAccount } from './ledger.ts';
import { levelOf, newProgress, type Progress } from './level.ts';
import { type Building, createEstate, deedLimit, PROPERTY, priceOf, renovationCost } from './property.ts';
import { type Reward, reward } from './reward.ts';
import { cappedTip, INTERCITY, PASSENGERS, RIDES, taxiOrder } from './taxi.ts';

/** How people are assumed to play: the share of them, minutes on a day they play, and how often that is. */
export const HABITS = [
  { name: 'casual', share: 0.7, minutes: 20, days: 0.4 },
  { name: 'regular', share: 0.25, minutes: 90, days: 0.7 },
  { name: 'heavy', share: 0.05, minutes: 360, days: 0.95 },
] as const;

const KINDS: JobKind[] = ['taxi', 'delivery', 'bus', 'race'];
const round500 = (soums: number) => Math.round(soums / 500) * 500;

/** What nobody can know before there are players: how often a race has a rival in it. */
const RIVALS = 0.3;

/** One finished job of a driver of some skill (0..1): what it pays and how long it takes, minutes. */
export function guessJob(kind: JobKind, skill: number, random: () => number) {
  const between = (a: number, b: number) => a + (b - a) * random();
  const tour = kind === 'bus' || kind === 'race';
  // Past the newcomer's levels, at any hour of the day.
  const order = kind === 'taxi' ? taxiOrder(5, between(0, 86_400_000), random) : undefined;
  const far = order?.ride === 'intercity';
  // Where a kitchen is near, most deliveries carry its food, some to two doors.
  const meal = kind === 'delivery' && random() < FOOD.share;
  const two = meal && random() < FOOD.two;
  const metres = tour
    ? Array.from({ length: TOUR.legs }, () => between(TOUR.short, TOUR.long)).reduce((a, b) => a + b)
    : between(far ? INTERCITY.short : JOB.rideShort, far ? INTERCITY.long : JOB.rideLong) +
      (two ? between(JOB.rideShort, JOB.rideLong) : 0);
  const fragile = kind === 'delivery' && !meal && random() < FRAGILE.share;
  const full =
    fareFor(kind, metres) * (fragile ? FRAGILE.pay : 1) * (meal ? FOOD.pay * (two ? 1 + PARCEL.side : 1) : 1);
  // A cheaper kind of ride never goes below the least fare.
  const fare = round500(order ? Math.max(TARIFF[kind].minimum, full * RIDES[order.ride].pay) : full);
  const good = random() < skill;
  // Average speed through town, m/s, and the time to reach the start.
  const pace = kind === 'race' ? 8 + 10 * skill : 9;
  let minutes = 1 + metres / pace / 60;
  let earned = fare;
  if (kind === 'taxi' && order?.ride !== 'parcel') {
    const liked = tipFor(fare, good ? 5 : 4) * (order?.who ? PASSENGERS[order.who].tip : 1);
    earned += cappedTip(fare, liked);
  }
  // A careless driver shakes a parcel, a fragile one most.
  // A good driver takes the second parcel too, and arrives without a dent.
  const side = !meal && metres >= PARCEL.least ? round500(fare * PARCEL.side) : 0;
  if (kind === 'delivery')
    earned = good
      ? fare + round500(fare * 0.15) + round500(fare * PARCEL.whole) + side
      : round500(fare * (fragile ? 0.6 : 0.9));
  if (kind === 'bus') {
    minutes += (TOUR.legs * BUS.boardMs) / 60_000;
    earned += (((TOUR.legs - 1) * (1 + BUS.crowd)) / 2) * BUS.ticket + tipFor(fare, good ? 5 : 3);
  }
  if (kind === 'race') {
    const medal = RACE.medals.findIndex((needed) => pace >= needed);
    earned = medal < 0 ? 0 : round500(fare * RACE.pay[medal]);
    if (medal >= 0 && random() < RIVALS * skill) earned += round500(fare * RACE.winner);
  }
  return { metres: Math.round(metres), earned: Math.round(earned), minutes };
}

interface Sim {
  player: string;
  habit: (typeof HABITS)[number];
  skill: number;
  progress: Progress;
  unseen: number;
}

export interface Snapshot {
  day: number;
  /** Money in all wallets, and the wallet of the middle player, the richest tenth and hundredth. */
  supply: number;
  median: number;
  p90: number;
  p99: number;
  level: number;
}
export interface Report {
  players: number;
  days: number;
  snapshots: Snapshot[];
  /** Net money put into the game by each reason; negative ones are sinks. */
  flow: Partial<Record<Reason, number>>;
  /** Income for an hour of each job, for a middle driver. */
  perHour: Record<JobKind, number>;
  /** Days of rent that pay a building back. */
  paybackDays: number;
  /**
   * Sums of the last ten days: what work and places paid, what rent paid, what businesses brought over their supplies,
   * what went into buildings.
   */
  last: { work: number; rent: number; trade: number; bought: number };
  deeds: number;
  /** Share of players who own as many buildings as their level allows: they have nothing left to spend on. */
  full: number;
  book: Book;
}

export interface SimOptions {
  players: number;
  days: number;
  seed: number;
  /** Real building shapes; used again under new names when there are not enough, as in a bigger city. */
  buildings: Building[];
  /** False: without the day's tasks, to see what they add. */
  daily?: boolean;
}

export function simulate(o: SimOptions): Report {
  let seed = (o.seed % 2147483646) + 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const book = newBook();
  const estate = createEstate(book);
  const start = Date.UTC(2027, 0, 1, 7);
  const sims: Sim[] = Array.from({ length: o.players }, (_, i) => {
    const at = random();
    let sum = 0;
    const habit = HABITS.find((h) => at < (sum += h.share)) ?? HABITS[0];
    openWallet(book, `s${i}`);
    return { player: `s${i}`, habit, skill: random(), progress: newProgress(), unseen: 0 };
  });

  /** Free buildings by price, dearest first; a bought one is replaced by a copy. */
  const market = o.buildings.map((b) => ({ b, price: priceOf(b) })).sort((a, b) => b.price - a.price);
  let copies = 0;
  const dearest = (money: number) => {
    let low = 0;
    let high = market.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (market[mid].price > money) low = mid + 1;
      else high = mid;
    }
    return low < market.length ? low : -1;
  };

  const everything = newAlbum({ found: PLACES.map((p) => p.code), photos: [] });
  const snapshots: Snapshot[] = [];
  const last = { work: 0, rent: 0, trade: 0, bought: 0 };
  for (let day = 1; day <= o.days; day++) {
    const now = start + (day - 1) * 86_400_000;
    for (const sim of sims) {
      if (random() >= sim.habit.days) continue;
      const late = day > o.days - 10;
      const pay = (r: Reward) => {
        for (const row of reward(book, sim.progress, r, now).rows) if (late) last.work += row.delta;
      };
      // A new player meets a few places a day until there are none left.
      for (let n = 0; n < 2 && sim.unseen < PLACES.length; n++) {
        const place = PLACES[sim.unseen++];
        pay(foundReward(place, sim.player));
        pay(photoReward(place, sim.player));
        if (sim.unseen === PLACES.length) pay(gatesReward(everything, sim.player)!);
      }

      const done = new Map<JobKind, { money: number; xp: number; cap?: number }>();
      let fuel = 0;
      for (let left = sim.habit.minutes; left > 0; ) {
        const kind = KINDS[Math.floor(random() * KINDS.length)];
        const job = guessJob(kind, sim.skill, random);
        left -= job.minutes;
        fuel += fuelFor({ kind, routeM: job.metres });
        const r = jobReward({ kind, id: '', state: 'done', earned: job.earned, routeM: job.metres } as Job, sim.player);
        const sum = done.get(kind) ?? { money: 0, xp: 0, cap: r.xp!.dailyCap };
        sum.money += r.money!;
        sum.xp += r.xp!.amount;
        done.set(kind, sum);
      }
      // One pay for a kind and a day: the same money and capped experience, without millions of ledger keys.
      for (const [kind, sum] of done) {
        pay({
          key: `${kind}:${sim.player}:${day}`,
          player: sim.player,
          reason: kind === 'bus' ? 'taxi' : kind,
          money: sum.money,
          xp: { code: kind, amount: sum.xp, dailyCap: sum.cap },
        });
      }

      // All three of the day's tasks, every day played: the most they can add.
      const prize = DAILY_PRIZE[0] + DAILY_PRIZE[1] + DAILY_PRIZE[2];
      if (o.daily !== false)
        pay({ key: `daily:${sim.player}:${day}`, player: sim.player, reason: 'mission', money: prize });

      // As for the pay: one row a day.
      const spent = Math.min(fuel, book.balances.get(sim.player)!);
      if (spent) transfer(book, `fuel:${sim.player}:${day}`, 'refuel', sim.player, worldAccount('refuel'), spent);

      for (const deed of estate.owned(sim.player)) {
        const got = estate.collect(sim.player, deed.building, now);
        if (got.ok && late) last.rent += got.amount;
      }
      // Businesses, the dearest the money reaches, fully staffed and supplied once a visit.
      for (let deed of estate.owned(sim.player)) {
        const act = (deal: Traded) => {
          if (deal.ok) estate.keep((deed = deal.deed));
          return deal;
        };
        if (!deed.business) {
          const money = book.balances.get(sim.player)!;
          const kind = BUSINESS_KINDS.findLast((k) => BUSINESS[k].setup <= money);
          if (!kind || !act(openBusiness(book, deed, kind, estate.owned(sim.player), now)).ok) continue;
        }
        for (let i = 0; i < TRADE.hands; i++) act(hire(book, deed, now));
        // Opening and hiring are investments, not part of what a business brings.
        for (const deal of [act(takeTill(book, deed, now)), act(orderSupplies(book, deed, TRADE.order, now))]) {
          if (deal.ok && late) for (const row of deal.rows) last.trade += row.delta;
        }
      }
      // An investor: while there is room, buys the dearest building the money reaches.
      while (estate.owned(sim.player).length < deedLimit(levelOf(sim.progress.xp))) {
        const i = dearest(book.balances.get(sim.player)!);
        if (i < 0) break;
        const { b, price } = market[i];
        if (!estate.buy(sim.player, levelOf(sim.progress.xp), b, now).ok) break;
        // Named after the real building, not after the last copy: names that grow with every sale filled the memory.
        market[i] = { b: { ...b, id: `${b.id.split('+')[0]}+${++copies}` }, price };
        if (late) last.bought += price;
      }
      // With no room left, the money goes into what is already owned.
      if (estate.owned(sim.player).length >= deedLimit(levelOf(sim.progress.xp))) {
        for (const { building, price } of estate.owned(sim.player)) {
          while (estate.renovate(sim.player, building, now).ok) if (late) last.bought += renovationCost(price);
        }
      }
    }
    book.done.clear(); // every key names its day, so none can come again
    if (day === 1 || day % 10 === 0 || day === o.days) {
      const wallets = sims.map((s) => book.balances.get(s.player)!).sort((a, b) => a - b);
      const at = (q: number) => wallets[Math.min(wallets.length - 1, Math.floor(q * wallets.length))];
      const levels = sims.map((s) => levelOf(s.progress.xp)).sort((a, b) => a - b);
      snapshots.push({
        day,
        supply: wallets.reduce((a, b) => a + b, 0),
        median: at(0.5),
        p90: at(0.9),
        p99: at(0.99),
        level: levels[levels.length >> 1],
      });
    }
  }

  const flow: Report['flow'] = {};
  for (const [account, balance] of book.balances) {
    if (account.startsWith('world:')) flow[account.slice(6) as Reason] = -balance;
  }
  const perHour = Object.fromEntries(
    KINDS.map((kind) => {
      let money = 0;
      let minutes = 0;
      for (let i = 0; i < 2000; i++) {
        const job = guessJob(kind, 0.5, random);
        money += job.earned;
        minutes += job.minutes;
      }
      return [kind, Math.round((money / minutes) * 60)];
    }),
  ) as Report['perHour'];
  return {
    players: o.players,
    days: o.days,
    snapshots,
    flow,
    perHour,
    paybackDays: 1 / PROPERTY.rentPerDay,
    last,
    deeds: sims.reduce((n, s) => n + estate.owned(s.player).length, 0),
    full: sims.filter((s) => estate.owned(s.player).length >= deedLimit(levelOf(s.progress.xp))).length / sims.length,
    book,
  };
}
