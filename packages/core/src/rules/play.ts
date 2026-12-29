/**
 * The play rules of one server: who has how much, who is on which job. No network and no clock of its own:
 * the game server calls it, gives it the cars it has accepted and the wall time, and sends what comes back.
 */

import { hire, openBusiness, orderSupplies, type Traded, takeTill, worked } from './business.ts';
import { type Act, type Carried, CITY, createDaily, type DailyState } from './daily.ts';
import { boosted, eventsAt } from './events.ts';
import {
  type Album,
  discover,
  foundReward,
  gatesReward,
  inView,
  newAlbum,
  PLACES,
  photoReward,
  TRAVEL,
  travelFare,
  warmth,
} from './explore.ts';
import { createFines, type Offence } from './fines.ts';
import { FOOD, type FoodPlaces, foodOrder, hotSeconds } from './food.ts';
import {
  acceptJob,
  type Car,
  cancelJob,
  driven,
  fuelFor,
  JOB,
  type Job,
  type JobKind,
  jobLive,
  jobReward,
  joinRace,
  offerJob,
  RACE,
  type Sighting,
  sighting,
  stepJob,
  TARIFF,
  welcomeJob,
} from './jobs.ts';
import { type Book, isWorld, newBook, openWallet, type Row, transfer, worldAccount } from './ledger.ts';
import { levelOf, newProgress, type Progress, tashkentDay } from './level.ts';
import { createHashar, HASHAR, mahallaOf, weekOf } from './mahalla.ts';
import type { PlayCommand, PlayEvent } from './messages.ts';
import {
  type Building,
  type BuildingIndex,
  buildingIndex,
  createEstate,
  type Deed,
  deedLimit,
  distanceTo,
  footprint,
  PROPERTY,
  priceOf,
  renovationCost,
  rentDue,
  rentPerDay,
  resaleOf,
  withinMeans,
} from './property.ts';
import { me, type Reward, reward, type XpEntry } from './reward.ts';
import type { Streets, Way } from './roads.ts';
import { createShop, type Opening, type PaintCode } from './shop.ts';
import { SIGHTS, type Sight, sideOf, sightsAlong } from './sights.ts';
import { createSocial, SOCIAL } from './social.ts';
import { STREET_RACE, streetPrize } from './street-race.ts';
import { standingOrder, type TaxiOrder } from './taxi.ts';

/** A new offer comes no sooner than this, so asking cannot be used to shop for the best fare. */
const BETWEEN_OFFERS = 5000;
/** ms a newcomer reads that they were paid before the next work is put before them. */
const NEXT_AFTER = 4000;
/** ms between two looks for the way to a place or a friend. */
const BETWEEN_WAYS = 2000;
/** A search takes a millisecond or so (router.ts); a belt all the same, so that no crowd can fill a tick with them. */
const WAYS_PER_TICK = 2;

/** What a player brings back from the database. */
export interface Saved {
  balance?: number;
  progress?: Progress;
  /** game.discovery: codes of the places found and photographed. */
  album?: { found: string[]; photos: string[] };
  /** A guest is not kept: what they own is free again when they leave. */
  guest?: boolean;
  /** A guest account whose state is kept all the same: friendships with them last the visit only. */
  visitor?: boolean;
  /** Has not said their age yet. */
  undeclared?: boolean;
  /** Said to be 18 or older. */
  adult?: boolean;
  /** game.xp_entry: the kinds of work done at least once. Without it the first of each kind counts from this visit. */
  done?: JobKind[];
  /** social.friendship: who this player is friends with. */
  friends?: string[];
  /** game.wallet_entry: soums fines had taken on the Tashkent day of `at`, the time they were summed (ms). */
  fined?: { amount: number; at: number };
  /** Today's tasks as they were stored. */
  daily?: DailyState;
  /** game.inventory: colours owned, and game.loot_opening: this month's boxes. */
  items?: string[];
  openings?: Opening[];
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
  /** game.property and game.property_deal: bought or rent collected, or given up. */
  deed?: Deed;
  sold?: string;
  /** social.friendship: begun or ended with this player. */
  friend?: string;
  unfriend?: string;
  /** game.inventory: a colour got, bought or from a box. */
  item?: PaintCode;
  opening?: Opening;
  /** The player's day tasks as they now stand, in absolute numbers: written with the money they paid. */
  daily?: DailyState;
}
export interface PlayOptions {
  streets: Streets;
  /** Where food is made; without it every delivery is a parcel. */
  food?: FoodPlaces;
  send(id: number, events: PlayEvent[]): void;
  /** Must not throw: keep what could not be written and try again. */
  store?(change: Change): void;
  /** Whether either of two players has blocked the other: they are hidden from each other. */
  blocked?(a: string, b: string): boolean;
  /** A block that has been read and ends a friendship; nothing while that cannot be said. */
  cut?(a: string, b: string): boolean;
  /** The store keeps what runs in a building; without that only a guest, who keeps nothing anyway, may open one. */
  keepsBusiness?: boolean;
  /** The store keeps how often a building was renovated; without that only a guest may renovate. */
  keepsRenovation?: boolean;
  /** 0 up to 1. */
  random(): number;
  /** A uuid for every job. */
  newId(): string;
  /** The city's buildings, and who owned which when the server started. */
  buildings?: Building[] | BuildingIndex;
  deeds?: Deed[];
  /** The store keeps colours and box openings; without that accounts cannot buy, and no box opens. */
  keepsItems?: boolean;
  /** The store keeps the day's tasks; without that none are counted, or a restart would pay them again. */
  keepsDaily?: boolean;
  /** What the store had of each mahalla today, for a restarted server. */
  dailyTotals?: Carried;
}
/** A newcomer is shown the way to a first job until this level, or until one is done. */
const NEWCOMER_LEVEL = 5;
/** The first place to reach: the square in the middle of the city. */
const FIRST = PLACES.find((p) => p.code === 'amir-temur')!;
type Goal = 'find' | 'photo' | 'job';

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
  guest: boolean;
  visitor: boolean;
  adult: boolean;
  undeclared: boolean;
  /** The last search for a building within their means. */
  offered?: { front: string; at: number; near?: Extract<PlayEvent, { type: 'building' }>['near'] };
  /** The kinds of work ever finished: the first of a kind has no time limit. */
  done: Set<JobKind>;
  /** Had experience when joining: not somebody to be taught again, even where the saves do not say what they did. */
  returned: boolean;
  /** The first steps as the client last heard them. */
  goal?: Goal;
  /** When the work that follows a newcomer's first pay comes to them, ms. */
  next?: number;
  /** What the job's way passes that is not yet found, and how many of them have been told. */
  sights?: { job: string; to: string; told: number; ahead: Sight[] };
  /** Just arrived: a mahalla's task may have been reached while they were away. */
  arrived?: boolean;
}

export function createPlay(o: PlayOptions) {
  const book: Book = newBook();
  const buildings = Array.isArray(o.buildings) || !o.buildings ? buildingIndex(o.buildings ?? []) : o.buildings;
  const estate = createEstate(book, o.deeds);
  const daily = o.keepsDaily ? createDaily(o.dailyTotals) : undefined;
  const seats = new Map<number, Seat>();
  const social = createSocial(book, seats, o);
  const hashar = createHashar();
  const fines = createFines(book);
  const cells = new Map<string, string>();
  // shortcut: kept in memory, so a restart starts the day's count anew.
  const prizes = new Map<string, { day: number; paid: number }>();
  /** Where this player lives: the mahalla of the first building owned. */
  const home = (seat: Seat) => {
    const deed = estate.owned(seat.player)[0];
    if (!deed) return;
    // Worked out once a building: every finished job asks this of every player.
    let mahalla = cells.get(deed.building);
    const b = mahalla ? undefined : buildings.get(deed.building);
    if (b) {
      const { x, z } = footprint(b.outline);
      cells.set(deed.building, (mahalla = mahallaOf(x, z)));
    }
    return mahalla;
  };
  /** The week the players were last told of. */
  let week: number | undefined;
  const hasharOf = (seat: Seat, now: number): PlayEvent[] => {
    const mahalla = home(seat);
    if (!mahalla) return [];
    return [{ type: 'mahalla', ...hashar.goal(mahalla, seat.player, now) }];
  };
  const shop = createShop(book, seats, o);
  /** By player, so that leaving and coming back does not skip the wait. */
  const nextOffer = new Map<string, number>();
  /** How often an owner hears what waits to be collected, ms. */
  const RETELL = 10_000;
  let retell = 0;
  // By account, so that neither cancelling nor coming back rolls a better passenger.
  // shortcut: forgotten when the server restarts.
  const orders = new Map<string, TaxiOrder>();

  /** The holidays the players were last told of. */
  let holidays = '';

  /** What is left of the job's time, and whether that clock waits for a jam. A countdown is shown to everybody. */
  const limit = (job: Job, now: number) => {
    const secondsLeft = jobLive(job) ? Math.max(0, Math.round((job.deadline - now) / 1000)) : 0;
    const countdown = job.state === 'accepted' && !!job.grid?.startAt && now < job.grid.startAt;
    if (countdown || !jobLive(job)) return { secondsLeft };
    if (job.untimed) return {};
    return job.state === 'offered' ? { secondsLeft } : { secondsLeft, pace: JOB.pace };
  };

  const report = (seat: Seat, job: Job, now: number): PlayEvent => {
    const target = job.state === 'picked_up' || job.state === 'done' ? job.dropoff : job.pickup;
    const way = jobLive(job) ? o.streets.way([seat.car.x, seat.car.z], target) : undefined;
    return {
      type: 'job',
      kind: job.kind,
      state: job.state,
      target,
      ...drawn(way),
      fare: job.fare,
      fuel: job.fuel,
      ...limit(job, now),
      ...(job.kind === 'delivery' ? { fragile: job.fragile, condition: Math.round(job.condition) } : {}),
      ...(job.ride ? { ride: job.ride } : {}),
      ...(job.food ? { food: job.food, heat: Math.round(job.heat!) } : {}),
      // Seconds until the meal starts to cool.
      ...(job.food && job.state === 'picked_up'
        ? { hot: Math.max(0, Math.ceil(hotSeconds(job.routeM) - (now - job.pickedAt - job.stood) / 1000)) }
        : {}),
      ...(job.who ? { who: job.who, jolts: job.harshMoments, rushed: Math.floor(job.fastSeconds / 5) } : {}),
      // The second parcel is told of once the first is loaded.
      ...(job.side && job.state === 'picked_up'
        ? { side: { at: job.side.at, fare: job.side.fare, taken: job.side.taken } }
        : {}),
      ...(job.legs.length > 1 ? { stop: job.leg + 1, stops: job.legs.length } : {}),
      ...(job.kind === 'bus' ? { passengers: job.passengers } : {}),
      ...(job.place ? { place: job.place } : {}),
      earned: job.earned,
      rating: job.rating,
      tip: job.tip,
      why: job.why,
    };
  };

  /** A way as a client draws it, to a tenth of a metre. */
  const drawn = (way: Way | undefined) => {
    const rounded = (v: number) => Math.round(v * 10) / 10;
    const route = way?.line.map(rounded) ?? [];
    return way?.heights ? { route, heights: way.heights.map(rounded) } : { route };
  };

  /** From what was done so far, so it needs nothing stored of its own. Money first, then the city. */
  const goalOf = ({ player, album, progress, done, returned }: Seat): Goal | undefined => {
    // Whoever has played before or has a friend is shown everything: their rent and friends must stay in reach.
    const newcomer = !returned && !done.size && !social.has(player) && levelOf(progress.xp) < NEWCOMER_LEVEL;
    if (newcomer) return 'job';
    // A metro station is underground and cannot be photographed: finding one is not yet the first find.
    if (!album.found.size || !PLACES.some((p) => p.kind !== 'metro' && album.found.has(p.code))) return 'find';
    if (!album.photos.size) return 'photo';
  };

  /** Whether this would be a newcomer's first ride: it is made short and easy. */
  const first = (seat: Seat, kind: JobKind) => (kind === 'taxi' || kind === 'delivery') && goalOf(seat) === 'job';

  const goalEvent = (seat: Seat): PlayEvent => {
    const step = goalOf(seat);
    seat.goal = step;
    // For the picture, the way leads back to the nearest place already reached: one may have driven on since.
    const far = (p: { x: number; z: number }) => Math.hypot(p.x - seat.car.x, p.z - seat.car.z);
    const place =
      step === 'find'
        ? FIRST
        : step === 'photo'
          ? PLACES.filter((p) => p.kind !== 'metro' && seat.album.found.has(p.code)).sort((a, b) => far(a) - far(b))[0]
          : undefined;
    if (!place) return { type: 'goal', step };
    const way = o.streets.way([seat.car.x, seat.car.z], [place.x, place.z]);
    return { type: 'goal', step, target: [Math.round(place.x), Math.round(place.z)], route: drawn(way).route };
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
      did(id, seat, { kind: 'place' }, now);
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
    did(id, seat, { kind: 'photo' }, now);
    // The picture's own message comes after the pay, so it is what stays on the screen.
    o.send(id, [...paid, { type: 'photo', code: place.code, first }, ...(first ? [albumOf(seat)] : [])]);
  };

  const buildingEvent = (seat: Seat, b: Building, now: number): PlayEvent => {
    const deed = estate.get(b.id);
    const price = deed?.price ?? priceOf(b);
    const mine = deed?.owner === seat.player;
    const level = deed?.level ?? 0;
    return {
      type: 'building',
      id: b.id,
      outline: b.outline,
      price,
      rentPerDay: rentPerDay(price, level),
      resale: resaleOf(price),
      level,
      ...(mine && level < PROPERTY.renovations ? { renovate: renovationCost(price) } : {}),
      due: deed && mine ? rentDue(deed, now) : 0,
      owner: !deed ? 'free' : mine ? 'mine' : 'taken',
    };
  };

  const businessEvent = (d: Deed, now: number): PlayEvent => {
    const b = d.business && worked(d.business, now);
    return {
      type: 'business',
      building: d.building,
      kind: b?.kind,
      staff: b?.staff ?? 0,
      supplies: b?.supplies ?? 0,
      till: b?.till ?? 0,
    };
  };
  /** The building as the player sees it, with its business when it is theirs. */
  const shown = (seat: Seat, b: Building, now: number): PlayEvent[] => {
    const deed = estate.get(b.id);
    return [buildingEvent(seat, b, now), ...(deed?.owner === seat.player ? [businessEvent(deed, now)] : [])];
  };

  /**
   * A free building round about other than the one in `front`: the nearest within the player's means, else the
   * cheapest. The search reads the city, some milliseconds: pressing again soon gets the same answer.
   */
  const another = (seat: Seat, front: string, now: number, help: (b: Building) => boolean) => {
    let last = seat.offered;
    if (!last || last.front !== front || now - last.at >= BETWEEN_WAYS) {
      const { x, z } = seat.car;
      const money = book.balances.get(seat.player) ?? 0;
      const free = (b: Building) => b.id !== front && !estate.get(b.id);
      const found = buildings.least(x, z, withinMeans(x, z, money, free));
      const near =
        found && help(found)
          ? { id: found.id, price: priceOf(found), metres: Math.round(distanceTo(found.outline, x, z)) }
          : undefined;
      last = seat.offered = { front, at: now, near };
    }
    return last.near;
  };

  /** Too dear, or somebody's: say which other one round about is within their means, or nearest to it. */
  const affordable = (seat: Seat, events: PlayEvent[], now: number): PlayEvent[] => {
    const front = events[0] as Extract<PlayEvent, { type: 'building' }>;
    const money = book.balances.get(seat.player) ?? 0;
    if (front.owner === 'mine' || (front.owner === 'free' && front.price <= money)) return events;
    // A dearer one is no help.
    const near = another(seat, front.id, now, (b) => front.owner === 'taken' || priceOf(b) < front.price);
    if (!near) return events;
    // One that can be bought from where the car stands takes the card itself: there is no way to be shown to it.
    const other = near.price <= money ? buildings.get(near.id) : undefined;
    if (other && distanceTo(other.outline, seat.car.x, seat.car.z) <= PROPERTY.reach) return shown(seat, other, now);
    return [{ ...front, near }, ...events.slice(1)];
  };

  const estateOf = (seat: Seat, now: number): PlayEvent => ({
    type: 'estate',
    owned: estate.owned(seat.player).map((d) => {
      // A building that a newer map no longer has is still owned and still pays.
      const b = buildings.get(d.building);
      const at = b ? footprint(b.outline) : { x: 0, z: 0 };
      return {
        id: d.building,
        x: at.x,
        z: at.z,
        rentPerDay: rentPerDay(d.price, d.level),
        due: rentDue(d, now) + (d.business ? worked(d.business, now).till : 0),
        // A till is taken at any time; rent alone waits out its hour.
        wait:
          d.business && worked(d.business, now).till
            ? 0
            : Math.max(0, Math.ceil((d.collectedAt + PROPERTY.collectEvery - now) / 1000)),
      };
    }),
    limit: deedLimit(levelOf(seat.progress.xp)),
    businesses: estate.owned(seat.player).filter((d) => d.business).length,
  });

  /**
   * The car is moved here; the client learns its place from the next snapshot, as after any refused move. The first
   * time to a place is driven.
   */
  const travel = (id: number, seat: Seat, code: string, now: number) => {
    const refuse = (why: string) => o.send(id, [{ type: 'refused', code: why }]);
    const { car, player, album, job } = seat;
    const place = album.found.has(code) ? PLACES.find((p) => p.code === code) : undefined;
    if (!place) return refuse('not-found');
    if (car.car) return refuse('on-foot');
    if (Math.abs(car.speed) >= JOB.stopped) return refuse('moving');
    if (job && jobLive(job)) return refuse('busy');
    const to = o.streets.pick(place.x, place.z, 0, Math.max(place.reach, 100), o.random);
    if (!to) return refuse('no-ride-here');
    const metres = Math.hypot(to[0] - car.x, to[1] - car.z);
    if (metres < TRAVEL.near) return refuse('too-near');
    const fare = travelFare(metres);
    const paid = transfer(book, `travel:${player}:${now}`, 'travel', player, worldAccount('travel'), fare);
    if (!paid.ok) return refuse(paid.why);
    const rows = paid.rows.filter((r) => !isWorld(r.account));
    o.store?.({ player, rows });
    // The city lies between -76 and 211 m, and a move that climbs too far at once is refused.
    const y = o.streets.height?.(to);
    Object.assign(car, { x: to[0], z: to[1], speed: 0 }, y === undefined ? undefined : { y });
    seat.seen = undefined; // it did not drive there
    o.send(
      id,
      rows.map((r) => ({ type: 'money', delta: r.delta, balance: r.balance, reason: r.reason })),
    );
  };

  /** Looked up over the whole city's streets, so not on every press. */
  const nextWay = new Map<string, number>();
  /** By body id: what is still to be looked up, the oldest first. */
  const waiting = new Map<number, () => void>();
  const guide = (id: number, seat: Seat, cmd: Extract<PlayCommand, { type: 'way' }>, now: number) => {
    const refuse = (code: string) => o.send(id, [{ type: 'refused', code }]);
    // One look in hand beyond the steady one: a press must not be lost to the refresh that has just gone out.
    const due = Math.max(now, nextWay.get(seat.player) ?? 0);
    if (due - now > BETWEEN_WAYS) return refuse('wait');
    nextWay.set(seat.player, due + BETWEEN_WAYS);
    // A newer press takes the older one's place in the queue: nobody waits for two.
    waiting.set(id, () => look(id, seat, cmd));
  };
  const look = (id: number, seat: Seat, cmd: Extract<PlayCommand, { type: 'way' }>) => {
    // A gate not yet found is a secret: there is no way to it to be had.
    const building = 'building' in cmd ? buildings.get(cmd.building) : undefined;
    const to =
      'friend' in cmd
        ? social.where(seat, cmd.friend)
        : 'building' in cmd
          ? building && footprint(building.outline)
          : PLACES.find((p) => p.code === cmd.code && (p.kind !== 'gate' || seat.album.found.has(p.code)));
    if (!to) return o.send(id, [{ type: 'refused', code: 'not-found' }]);
    const target: [number, number] = [Math.round(to.x), Math.round(to.z)];
    const way = o.streets.way([seat.car.x, seat.car.z], target);
    const what =
      'friend' in cmd ? { friend: cmd.friend } : 'building' in cmd ? { building: cmd.building } : { code: cmd.code };
    o.send(id, [{ type: 'way', ...what, target, ...drawn(way) }]);
  };

  /** Stores a property deal and returns what the player hears of the money. */
  const settled = (seat: Seat, deal: { rows: Row[] }, what: { deed?: Deed; sold?: string }) => {
    o.store?.({ player: seat.player, rows: deal.rows, ...what });
    return deal.rows.map((r): PlayEvent => ({ type: 'money', delta: r.delta, balance: r.balance, reason: r.reason }));
  };

  /** Keeps and stores a business deal, and returns what the player hears of it: nothing for a refused one. */
  const traded = (seat: Seat, deal: Traded, now: number): PlayEvent[] => {
    if (!deal.ok) return [];
    estate.keep(deal.deed);
    return [...settled(seat, deal, { deed: deal.deed }), businessEvent(deal.deed, now)];
  };

  const business = (id: number, seat: Seat, cmd: Extract<PlayCommand, { type: 'business' }>, now: number) => {
    const refuse = (code: string) => o.send(id, [{ type: 'refused', code }]);
    const deed = estate.get(cmd.building);
    if (deed?.owner !== seat.player) return refuse('not-yours');
    if (cmd.do === 'open' && !seat.guest && !o.keepsBusiness) return refuse('not-yet');
    const deal =
      cmd.do === 'open'
        ? openBusiness(book, deed, cmd.kind, estate.owned(seat.player), now)
        : cmd.do === 'hire'
          ? hire(book, deed, now)
          : orderSupplies(book, deed, cmd.hours, now);
    if (!deal.ok) return refuse(deal.why);
    o.send(id, [...traded(seat, deal, now), estateOf(seat, now)]);
  };

  const property = (id: number, seat: Seat, cmd: Extract<PlayCommand, { type: 'property' }>, now: number) => {
    const refuse = (code: string) => o.send(id, [{ type: 'refused', code }]);
    const { car, player } = seat;
    if (cmd.do === 'look') {
      const b = buildings.nearest(car.x, car.z);
      if (b) return o.send(id, [...affordable(seat, shown(seat, b, now), now), estateOf(seat, now)]);
      const near = another(seat, '', now, () => true);
      return o.send(id, [{ type: 'refused', code: 'no-building', ...(near ? { near } : {}) }]);
    }
    if (cmd.do === 'collect') {
      const events: PlayEvent[] = [];
      // Money waits but cannot be taken yet: say so, not that there is none.
      let early = false;
      for (const d of estate.owned(player)) {
        const deal = estate.collect(player, d.building, now);
        if (deal.ok) events.push(...settled(seat, deal, { deed: deal.deed }));
        else if (deal.why === 'too-soon' && rentDue(d, now)) early = true;
        events.push(...traded(seat, takeTill(book, estate.get(d.building)!, now), now));
      }
      return events.length ? o.send(id, [...events, estateOf(seat, now)]) : refuse(early ? 'too-soon' : 'nothing-due');
    }
    const b = buildings.get(cmd.building);
    if (cmd.do === 'renovate') {
      // What nobody keeps would be paid for and lost at the next restart.
      if (!seat.guest && !o.keepsRenovation) return refuse('repair-not-yet');
      const deal = estate.renovate(player, cmd.building, now);
      if (!deal.ok) return refuse(deal.why);
      const events = settled(seat, deal, { deed: deal.deed });
      return o.send(id, [...events, ...(b ? shown(seat, b, now) : []), estateOf(seat, now)]);
    }
    if (cmd.do === 'buy') {
      // Bought only from in front of it.
      if (!b || distanceTo(b.outline, car.x, car.z) > PROPERTY.reach) return refuse('no-building');
      const deal = estate.buy(player, levelOf(seat.progress.xp), b, now);
      if (!deal.ok) return refuse(deal.why);
      return o.send(id, [
        ...settled(seat, deal, { deed: deal.deed }),
        ...shown(seat, b, now),
        estateOf(seat, now),
        ...hasharOf(seat, now),
      ]);
    }
    // What waits in the till goes to the seller before the building does.
    const held = estate.get(cmd.building);
    const till = held?.owner === player ? traded(seat, takeTill(book, held, now), now) : [];
    const deal = estate.sell(player, cmd.building, now);
    if (!deal.ok) return refuse(deal.why);
    const events = [...till, ...settled(seat, deal, { sold: cmd.building })];
    o.send(id, [...events, ...(b ? [buildingEvent(seat, b, now)] : []), estateOf(seat, now), ...hasharOf(seat, now)]);
  };

  /**
   * A race near this car whose countdown is running, so somebody is on its line. Before that a passer-by could start
   * the countdown of a race whose owner is still on the way.
   */
  const openRace = (car: Car, now: number) => {
    for (const { job } of seats.values()) {
      if (job?.kind !== 'race' || !jobLive(job) || job.state === 'picked_up') continue;
      const { startAt } = job.grid!;
      if (!startAt || now >= startAt || Math.hypot(car.x - job.pickup[0], car.z - job.pickup[1]) > RACE.join) continue;
      return job;
    }
  };

  /**
   * What of a job goes to the database: an order never taken is not worth a row, and job_order has no kind for a
   * race, so it would take the pay down with it.
   */
  const record = (job: Job, offered: boolean) => (offered || job.kind === 'race' ? undefined : job);
  const ended = (id: number, seat: Seat, job: Job, now: number, offered = job.why === 'expired') => {
    // A holiday pays more for its kind of work: decided by when the job is finished.
    if (job.state === 'done') job.earned = boosted(job.kind, job.earned!, now);
    // Working with a friend beside pays a little more.
    if (job.state === 'done' && social.company(seat)) {
      job.earned = Math.round((job.earned! * (100 + SOCIAL.companyPercent)) / 100);
    }
    const paid = job.state === 'done' ? reward(book, seat.progress, jobReward(job, seat.player), now) : undefined;
    if (job.state === 'done') {
      // The welcome ride's pay: the next work comes by itself, a moment after this one has been read.
      if (job.easy && !seat.done.size) seat.next = now + NEXT_AFTER;
      seat.done.add(job.kind);
    }
    const burned = job.state === 'done' ? refuel(seat, job) : [];
    const rows = [...(paid?.rows ?? []), ...burned];
    const kept = record(job, offered);
    if (rows.length || paid?.xp || kept) o.store?.({ player: seat.player, rows, xp: paid?.xp, job: kept });
    const spent = burned.map(
      (r): PlayEvent => ({ type: 'money', delta: r.delta, balance: r.balance, reason: r.reason }),
    );
    o.send(id, [report(seat, job, now), ...(paid?.events ?? []), ...spent]);
    if (job.state === 'done') {
      together(seat, now);
      did(
        id,
        seat,
        { kind: job.kind, rating: job.rating, food: job.food, condition: job.condition, heat: job.heat },
        now,
      );
    }
    // A gold medal: the money is small, the colour is not sold anywhere.
    if (job.kind === 'race' && job.state === 'done' && job.rating === 3) shop.award(id, 'chempion', now);
  };

  /** Driving a job took fuel. Somebody with less than that in the wallet drives on what is in the tank. */
  const refuel = (seat: Seat, job: Job): Row[] => {
    const cost = fuelFor(job);
    if (!cost) return [];
    const tank = worldAccount('refuel');
    const posted = transfer(book, `fuel:${job.id}:${seat.player}`, 'refuel', seat.player, tank, cost);
    if (!posted.ok) return [];
    job.fuel = cost;
    return posted.rows.filter((r) => !isWorld(r.account));
  };

  /** A finished job counts for the mahalla; when the hashar is reached, those who helped and are here get their share. */
  const together = (seat: Seat, now: number) => {
    const mahalla = home(seat);
    if (!mahalla) return;
    const helpers = new Set(hashar.add(mahalla, seat.player, now));
    for (const [id, neighbour] of seats) {
      const share = helpers.has(neighbour.player)
        ? reward(
            book,
            neighbour.progress,
            // A new id each time: after a restart the week begins anew, and its share is a new row in the database.
            {
              key: `hashar:${mahalla}:${weekOf(now)}:${o.newId()}`,
              player: neighbour.player,
              reason: 'reward',
              money: HASHAR.prize,
            },
            now,
          )
        : undefined;
      if (share?.rows.length) o.store?.({ player: neighbour.player, rows: share.rows });
      if (share || home(neighbour) === mahalla) o.send(id, [...(share?.events ?? []), ...hasharOf(neighbour, now)]);
    }
  };

  /** Who asks the day's tasks: what is open to them decides which they are given. */
  const asker = (seat: Seat) => ({
    player: seat.player,
    mahalla: home(seat) ?? CITY,
    newcomer: levelOf(seat.progress.xp) < FOOD.level,
    placesLeft: PLACES.some((p) => !seat.album.found.has(p.code)),
    kitchens: !!o.food,
  });
  /** Pays what the day's tasks have earned, stores them and tells them; `changed` when a count of theirs has moved. */
  const tasksOf = (id: number, seat: Seat, now: number, changed = false) => {
    if (!daily) return;
    const who = asker(seat);
    const paid = daily.due(who, now).map((r) => reward(book, seat.progress, r, now));
    const rows = paid.flatMap((p) => p.rows);
    if (changed || rows.length) o.store?.({ player: seat.player, rows, daily: daily.state(seat.player) });
    o.send(id, [...paid.flatMap((p) => p.events), { type: 'daily', ...daily.view(who, now) }]);
  };
  /** Counts for the day's tasks; when the mahalla's moves, the neighbours who are here hear it and may be paid. */
  const did = (id: number, seat: Seat, act: Act, now: number) => {
    if (!daily) return;
    const { counted, shared } = daily.count(asker(seat), act, now);
    if (!counted) return;
    tasksOf(id, seat, now, true);
    if (!shared) return;
    const mahalla = daily.mahalla(seat.player);
    for (const [other, neighbour] of seats)
      if (other !== id && daily.mahalla(neighbour.player) === mahalla) tasksOf(other, neighbour, now);
  };
  /** The day the players were last told the tasks of. */
  let today: number | undefined;

  // shortcut: a restart forgets what was told today; keep it with the player if a repeat after one is noticed.
  const pointed = new Map<string, { day: number; codes: Set<string> }>();
  /** One place is told to one player once a day. */
  const pointedToday = (player: string, now: number) => {
    const day = tashkentDay(now);
    let told = pointed.get(player);
    if (told?.day !== day) pointed.set(player, (told = { day, codes: new Set() }));
    return told.codes;
  };

  /** When a passenger or a parcel is aboard, the way to the door is looked over for sights, once a leg. */
  const lookOut = (seat: Seat, job: Job, now: number) => {
    // Not a newcomer's first job: that one tells them one thing at a time.
    if ((job.kind !== 'taxi' && job.kind !== 'delivery') || !seat.done.size) return;
    const to = `${job.dropoff}`;
    if (seat.sights?.job === job.id && seat.sights.to === to) return;
    const told = seat.sights?.job === job.id ? seat.sights.told : 0;
    const way = o.streets.way([seat.car.x, seat.car.z], job.dropoff);
    const known = new Set([...seat.album.found, ...pointedToday(seat.player, now)]);
    const ahead = way ? sightsAlong(way.line, known, o.streets).slice(0, SIGHTS.most - told) : [];
    seat.sights = { job: job.id, to, told, ahead };
  };
  /** Says a sight as the car comes up to it. */
  const point = (id: number, seat: Seat, job: Job, now: number) => {
    const s = seat.sights;
    if (s?.job !== job.id || job.state !== 'picked_up') return;
    const near = s.ahead.findIndex((a) => Math.hypot(a.at[0] - seat.car.x, a.at[1] - seat.car.z) < SIGHTS.tell);
    if (near < 0) return;
    const [sight] = s.ahead.splice(near, 1);
    const today = pointedToday(seat.player, now);
    if (seat.album.found.has(sight.code) || today.has(sight.code)) return;
    today.add(sight.code);
    s.told++;
    const side = sideOf(seat.car, sight);
    o.send(id, [{ type: 'sight', code: sight.code, side, ...(job.kind === 'taxi' ? { taxi: true } : {}) }]);
  };

  return {
    /** A street race's finish, as the race feature judged it; `race` is never the same for two races. */
    finished(f: { player: string; race: string; place: number; entrants: number }, now: number) {
      const money = streetPrize(f.place, f.entrants);
      const found = [...seats].find(([, seat]) => seat.player === f.player);
      if (!found) return;
      const [id, seat] = found;
      did(id, seat, { kind: 'race', rating: 1 }, now);
      if (!money) return;
      const day = tashkentDay(now);
      const before = prizes.get(f.player);
      const paid = before?.day === day ? before.paid : 0;
      if (paid >= STREET_RACE.daily) return;
      const r = { key: `race:${f.race}:${f.player}`, player: f.player, reason: 'reward', money } as const;
      const out = reward(book, seat.progress, r, now);
      if (!out.rows.length) return;
      prizes.set(f.player, { day, paid: paid + 1 });
      o.store?.({ player: f.player, rows: out.rows });
      o.send(id, out.events);
    },
    /** False when this player is already in: one wallet, one seat. */
    join(id: number, player: string, car: Car, saved?: Saved): boolean {
      if (seats.has(id) || book.balances.has(player)) return false;
      openWallet(book, player, saved?.balance);
      if (saved?.fined) fines.carry(player, saved.fined);
      const album = newAlbum(saved?.album);
      const progress = saved?.progress ?? newProgress();
      const guest = !!saved?.guest;
      const visitor = guest || !!saved?.visitor;
      const [adult, undeclared] = [!!saved?.adult, !!saved?.undeclared];
      // Saves that do not say what was done: only a newcomer is taken to have done nothing, so that coming back does
      // not make every job a first one again.
      const before = levelOf(progress.xp) < NEWCOMER_LEVEL ? [] : (Object.keys(TARIFF) as JobKind[]);
      const done = new Set(saved?.done ?? before);
      const returned = progress.xp > 0;
      daily?.join(player, saved?.daily);
      const arrived = !!daily;
      seats.set(id, {
        player,
        car,
        progress,
        album,
        warm: 0,
        guest,
        visitor,
        adult,
        undeclared,
        done,
        returned,
        arrived,
      });
      social.join(player, saved?.friends);
      shop.join(player, saved ?? {});
      return true;
    },
    leave(id: number) {
      const seat = seats.get(id);
      if (!seat) return;
      const offered = seat.job?.state === 'offered';
      const left = seat.job && cancelJob(seat.job) ? record(seat.job, offered) : undefined;
      if (left) o.store?.({ player: seat.player, rows: [], job: left });
      if (seat.guest) {
        for (const sold of estate.release(seat.player)) o.store?.({ player: seat.player, rows: [], sold });
      }
      social.leave(id);
      shop.leave(id);
      waiting.delete(id);
      book.balances.delete(seat.player);
      seats.delete(id);
    },
    /**
     * A newcomer who has just arrived finds a passenger already waiting a little way ahead: nothing to press before
     * driving. Not asked again for somebody who reconnects with a job or has been paid.
     */
    welcome(id: number, now: number) {
      const seat = seats.get(id);
      if (!seat || seat.job || goalOf(seat) !== 'job') return false;
      const job = welcomeJob('taxi', o.newId(), seat.car, o.streets, o.random, now);
      if (!job) return false;
      job.untimed = true;
      const road = o.streets.way([seat.car.x, seat.car.z], job.pickup)?.metres;
      acceptJob(job, seat.car, now, road);
      seat.job = job;
      o.send(id, [report(seat, job, now)]);
      return true;
    },
    /** An offence the traffic saw this player commit. */
    fine(id: number, offence: Offence, now: number) {
      const seat = seats.get(id);
      // A race is driven far over the limit and through red lights: nothing is said from the start signal to its end.
      // A first race has no time limit, so the silence ends where the limit of any other would.
      if (!seat || (seat.job?.kind === 'race' && seat.job.state === 'picked_up' && now < seat.job.deadline)) return;
      const due = fines(seat.player, offence, now, seat.progress.xp);
      if (!due) return;
      const money = due.rows.length ? settled(seat, due, {}) : [];
      o.send(id, [...money, { type: 'fine', kind: offence.kind, amount: due.amount, ...(due.hint && { hint: true }) }]);
    },
    /** For the server, before it dresses a car in a colour a client asks for. */
    mayPaint: shop.mayPaint,
    command(id: number, cmd: PlayCommand, now: number) {
      const seat = seats.get(id);
      if (!seat) return;
      const refuse = (code: string) => o.send(id, [{ type: 'refused', code }]);
      const { job } = seat;
      if (cmd.type === 'social') return social.command(id, cmd, now);
      if (cmd.type === 'shop') return shop.command(id, cmd, now);
      if (cmd.type === 'me') {
        // A client that (re)connects forgets its job and hears it again here.
        const running = job && jobLive(job) ? [report(seat, job, now)] : [];
        const first = goalOf(seat) ? [goalEvent(seat)] : [];
        const state = [me(book, seat.progress, seat.player), albumOf(seat), estateOf(seat, now)];
        const on = eventsAt(now);
        const holiday: PlayEvent[] = on.length ? [{ type: 'events', on }] : [];
        o.send(id, [...state, ...hasharOf(seat, now), ...holiday, ...first, ...running]);
        return social.hello(id);
      }
      if (cmd.type === 'photo') return photograph(id, seat, now);
      if (cmd.type === 'way') return guide(id, seat, cmd, now);
      if (cmd.type === 'travel') return travel(id, seat, cmd.code, now);
      if (cmd.type === 'property') return property(id, seat, cmd, now);
      if (cmd.type === 'business') return business(id, seat, cmd, now);
      if (cmd.do === 'ask') {
        if (job && jobLive(job)) return refuse('busy');
        if (now < (nextOffer.get(seat.player) ?? 0)) return refuse('wait');
        nextOffer.set(seat.player, now + BETWEEN_OFFERS);
        const open = cmd.kind === 'race' ? openRace(seat.car, now) : undefined;
        const order =
          cmd.kind === 'taxi'
            ? standingOrder(orders.get(seat.player), levelOf(seat.progress.xp), now, o.random)
            : undefined;
        if (order) orders.set(seat.player, order);
        const meal =
          cmd.kind === 'delivery' && o.food && levelOf(seat.progress.xp) >= FOOD.level
            ? foodOrder(o.food, seat.car, JOB.pickupNear, JOB.pickupFar, o.random)
            : undefined;
        seat.job = open
          ? joinRace(open, o.newId(), seat.car, now)
          : offerJob(cmd.kind, o.newId(), seat.car, o.streets, o.random, now, first(seat, cmd.kind), order, meal);
        if (seat.job) seat.job.untimed = !seat.done.has(cmd.kind);
        return seat.job ? o.send(id, [report(seat, seat.job, now)]) : refuse('no-ride-here');
      }
      if (cmd.do === 'accept') {
        const road = job && o.streets.way([seat.car.x, seat.car.z], job.pickup)?.metres;
        if (!job || !acceptJob(job, seat.car, now, road)) return refuse('no-offer');
        return o.send(id, [report(seat, job, now)]);
      }
      const offered = job?.state === 'offered';
      if (!job || !cancelJob(job)) return refuse('no-job');
      ended(id, seat, job, now, offered);
    },
    /** Call every server tick with the wall time in ms. */
    tick(now: number) {
      social.tick(now);
      // What has gathered is for the server to say: owners are told again while they play.
      if (now >= retell) {
        retell = now + RETELL;
        for (const [id, seat] of seats) if (estate.owned(seat.player).length) o.send(id, [estateOf(seat, now)]);
      }
      let ran = 0;
      for (const [id, run] of waiting) {
        if (ran++ === WAYS_PER_TICK) break;
        waiting.delete(id);
        run();
      }
      const on = eventsAt(now);
      if (on.join() !== holidays) {
        holidays = on.join();
        for (const id of seats.keys()) o.send(id, [{ type: 'events', on }]);
      }
      if (weekOf(now) !== week) {
        // A new week begins at nothing, and whoever is looking should see that.
        if (week !== undefined) {
          for (const [id, seat] of seats) {
            const events = hasharOf(seat, now);
            if (events.length) o.send(id, events);
          }
        }
        week = weekOf(now);
      }
      if (daily && tashkentDay(now) !== today) {
        // At midnight whoever is looking should see the new tasks.
        if (today !== undefined) for (const [id, seat] of seats) tasksOf(id, seat, now);
        today = tashkentDay(now);
      }
      for (const [id, seat] of seats) {
        explore(id, seat, now);
        if (seat.arrived) {
          seat.arrived = false;
          tasksOf(id, seat, now);
        }
        if (goalOf(seat) !== seat.goal) o.send(id, [goalEvent(seat)]);
        if (seat.next && now >= seat.next) {
          seat.next = undefined;
          // Offered, not taken: from here on it is theirs to choose. Bread to a mahalla, when a street leads on.
          if (!seat.job || !jobLive(seat.job)) {
            const job = welcomeJob('delivery', o.newId(), seat.car, o.streets, o.random, now);
            if (job) {
              job.untimed = !seat.done.has('delivery');
              seat.job = job;
              o.send(id, [report(seat, job, now)]);
            }
          }
        }
        const { job } = seat;
        if (!job || !jobLive(job)) continue;
        point(id, seat, job, now);
        if (!stepJob(job, seat.car, now)) continue;
        if (job.state === 'picked_up') lookOut(seat, job, now);
        // Whoever got in was ridden with: the next order is a new one.
        if (job.kind === 'taxi' && job.state === 'picked_up') orders.delete(seat.player);
        if (jobLive(job)) o.send(id, [report(seat, job, now)]);
        else ended(id, seat, job, now);
      }
    },
  };
}
