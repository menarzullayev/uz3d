/**
 * Owning buildings: the price of a floor area in its place, rent that gathers, one owner per building.
 * Mirrors game.property_rule, game.property and game.property_deal. Money goes to and comes from `world:property`.
 */
import type { Business } from './business.ts';
import { type Book, isWorld, type Posted, type Row, transfer, worldAccount } from './ledger.ts';

/** A building as TileLogic.buildings gives it: the outline is x, z, x, z, ... in metres. */
export interface Building {
  id: string;
  outline: number[];
  height: number;
}
/** game.property: who owns what since when. */
export interface Deed {
  building: string;
  owner: string;
  price: number;
  boughtAt: number;
  /** Rent is paid up to here. */
  collectedAt: number;
  /** What runs in the building, if anything. */
  business?: Business;
  /** Times renovated. */
  level?: number;
}

const DAY = 86_400_000;
export const PROPERTY = {
  /** Soums for a square metre of floor at the edge of the centre, and how far the centre reaches, metres. */
  perM2: 8000,
  centreRadius: 4000,
  centreBoost: 2,
  floorHeight: 3.2,
  cheapest: 200_000,
  /** Of the price, each day. It gathers for `keepDays` and then waits to be collected. */
  rentPerDay: 0.005,
  keepDays: 7,
  /** Rent may be collected this often, ms. */
  collectEvery: 3_600_000,
  /** The city buys a building back for this share of what was paid. */
  resale: 0.7,
  /** How near the outline the car must be to look and to buy, metres. */
  reach: 40,
  /** How far round the car another building is looked for, when the one in front costs too much, metres. */
  around: 300,
  /** A player may own `base` buildings and one more every `perLevels` levels, at most `most`. */
  base: 2,
  perLevels: 3,
  most: 20,
  /** Renovation: something to spend on when there is no room for more buildings. Each costs this share of the
   * price paid and raises the rent by `renovationGain`, so it pays itself back slowly. */
  renovation: 0.3,
  renovationGain: 0.1,
  renovations: 3,
} as const;

const points = (o: number[]) => Array.from({ length: o.length / 2 }, (_, i) => [o[2 * i], o[2 * i + 1]] as const);
export function footprint(outline: number[]): { area: number; x: number; z: number } {
  const p = points(outline);
  let area = 0;
  let x = 0;
  let z = 0;
  p.forEach(([ax, az], i) => {
    const [bx, bz] = p[(i + 1) % p.length];
    area += ax * bz - bx * az;
    x += ax / p.length;
    z += az / p.length;
  });
  return { area: Math.abs(area) / 2, x, z };
}

/** 0 inside, else metres to the nearest wall. */
export function distanceTo(outline: number[], x: number, z: number): number {
  const p = points(outline);
  let inside = false;
  let best = Number.POSITIVE_INFINITY;
  p.forEach(([ax, az], i) => {
    const [bx, bz] = p[(i + 1) % p.length];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) inside = !inside;
    const dx = bx - ax;
    const dz = bz - az;
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - along * dx, z - az - along * dz));
  });
  return inside ? 0 : best;
}

/** Whole thousands, from the floor area and the distance to the centre of the city (the origin). */
export function priceOf(b: Building): number {
  const { area, x, z } = footprint(b.outline);
  const floors = Math.max(1, Math.round(b.height / PROPERTY.floorHeight));
  const place = 1 + PROPERTY.centreBoost * Math.max(0, 1 - Math.hypot(x, z) / PROPERTY.centreRadius);
  return Math.max(PROPERTY.cheapest, Math.round((area * floors * PROPERTY.perM2 * place) / 1000) * 1000);
}
export const rentPerDay = (price: number, level = 0) =>
  Math.floor(price * PROPERTY.rentPerDay * (1 + PROPERTY.renovationGain * level));
export const renovationCost = (price: number) => Math.floor(price * PROPERTY.renovation);
/** Gathered and not yet collected. */
export const rentDue = (deed: Deed, now: number) =>
  Math.floor(
    rentPerDay(deed.price, deed.level) * Math.max(0, Math.min(PROPERTY.keepDays, (now - deed.collectedAt) / DAY)),
  );
export const resaleOf = (price: number) => Math.floor(price * PROPERTY.resale);
export const deedLimit = (level: number) =>
  Math.min(PROPERTY.most, PROPERTY.base + Math.floor(level / PROPERTY.perLevels));

const CELL = 64;
/** What the rules ask of the city's buildings: a list in memory, or tiles read as they are needed. */
export interface BuildingIndex {
  get(id: string): Building | undefined;
  /** The building whose wall is nearest, within reach. */
  nearest(x: number, z: number): Building | undefined;
  /** Of those round a point, the one with the smallest rank; `get` knows it afterwards. None without a rank. */
  least(x: number, z: number, rank: Rank): Building | undefined;
}
export type Rank = (b: Building) => number | undefined;
/** The smallest of a lot. */
export function leastOf(lot: Iterable<Building>, rank: Rank): Building | undefined {
  let best: Building | undefined;
  let low = Number.POSITIVE_INFINITY;
  for (const b of lot) {
    const r = rank(b);
    if (r !== undefined && r < low) {
      best = b;
      low = r;
    }
  }
  return best;
}
/**
 * What is offered to somebody the building in front is too dear for: the nearest they can pay for, else the cheapest
 * round about, to save for.
 */
export const withinMeans =
  (x: number, z: number, money: number, free: (b: Building) => boolean): Rank =>
  (b) => {
    const far = distanceTo(b.outline, x, z);
    if (far > PROPERTY.around || !free(b)) return undefined;
    const price = priceOf(b);
    return price <= money ? far : PROPERTY.around + price;
  };
/** Buildings by id and by place. */
export function buildingIndex(buildings: readonly Building[]): BuildingIndex {
  const byId = new Map<string, Building>();
  const cells = new Map<string, Building[]>();
  for (const b of buildings) {
    byId.set(b.id, b);
    const xs = points(b.outline).map(([x]) => x);
    const zs = points(b.outline).map(([, z]) => z);
    const from = (v: number[]) => Math.floor((Math.min(...v) - PROPERTY.reach) / CELL);
    const to = (v: number[]) => Math.floor((Math.max(...v) + PROPERTY.reach) / CELL);
    for (let i = from(xs); i <= to(xs); i++) {
      for (let j = from(zs); j <= to(zs); j++) {
        const key = `${i}:${j}`;
        const cell = cells.get(key);
        if (cell) cell.push(b);
        else cells.set(key, [b]);
      }
    }
  }
  return {
    get: (id: string) => byId.get(id),
    least: (_x, _z, rank) => leastOf(buildings, rank), // a small list: the whole of it
    nearest(x, z) {
      let best: Building | undefined;
      let far: number = PROPERTY.reach;
      for (const b of cells.get(`${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`) ?? []) {
        const d = distanceTo(b.outline, x, z);
        if (d <= far) {
          best = b;
          far = d;
        }
      }
      return best;
    },
  };
}

export type DeedRefusal =
  'no-building' | 'taken' | 'too-many' | 'not-enough' | 'not-yours' | 'too-soon' | 'nothing-due' | 'renovated';
export type Dealt = { ok: true; rows: Row[]; amount: number; deed: Deed } | { ok: false; why: DeedRefusal };

const paid = (posted: Posted, amount: number, deed: Deed): Dealt => {
  if (posted.ok) return { ok: true, rows: posted.rows.filter((r) => !isWorld(r.account)), amount, deed };
  if (posted.why === 'not-enough') return { ok: false, why: 'not-enough' };
  // Bought, sold and bought again within one millisecond: the key is taken, ask again.
  if (posted.why === 'duplicate') return { ok: false, why: 'too-soon' };
  throw new Error(`property payment refused: ${posted.why}`);
};

/** Who owns which building. `saved` is game.property as it was stored. */
export function createEstate(book: Book, saved: readonly Deed[] = []) {
  const deeds = new Map<string, Deed>();
  /** By owner, so that a message of one player never looks through the whole city. */
  const holdings = new Map<string, Set<string>>();
  const world = worldAccount('property');
  const keep = (d: Deed) => {
    deeds.set(d.building, d);
    const set = holdings.get(d.owner);
    if (set) set.add(d.building);
    else holdings.set(d.owner, new Set([d.building]));
  };
  const drop = (d: Deed) => {
    deeds.delete(d.building);
    holdings.get(d.owner)?.delete(d.building);
  };
  for (const d of saved) keep({ ...d });
  const owned = (player: string) => Array.from(holdings.get(player) ?? [], (b) => deeds.get(b)!);
  return {
    get: (building: string) => deeds.get(building),
    owned,
    /** A deed changed by something else than buying, selling and rent. */
    keep,
    buy(player: string, level: number, b: Building, now: number): Dealt {
      if (deeds.has(b.id)) return { ok: false, why: 'taken' };
      if (owned(player).length >= deedLimit(level)) return { ok: false, why: 'too-many' };
      const price = priceOf(b);
      const deed = { building: b.id, owner: player, price, boughtAt: now, collectedAt: now };
      const result = paid(
        transfer(book, `buy:${b.id}:${player}:${now}`, 'property', player, world, price),
        price,
        deed,
      );
      if (result.ok) keep(deed);
      return result;
    },
    /** Sells back to the city; rent not yet collected is paid with it. */
    sell(player: string, building: string, now: number): Dealt {
      const deed = deeds.get(building);
      if (deed?.owner !== player) return { ok: false, why: 'not-yours' };
      const amount = resaleOf(deed.price) + rentDue(deed, now);
      const key = `sell:${building}:${player}:${deed.boughtAt}`;
      const result = paid(transfer(book, key, 'property', world, player, amount), amount, deed);
      if (result.ok) drop(deed);
      return result;
    },
    collect(player: string, building: string, now: number): Dealt {
      const deed = deeds.get(building);
      if (deed?.owner !== player) return { ok: false, why: 'not-yours' };
      if (now - deed.collectedAt < PROPERTY.collectEvery) return { ok: false, why: 'too-soon' };
      const amount = rentDue(deed, now);
      if (!amount) return { ok: false, why: 'nothing-due' };
      // The key names the period, so the same rent can never be paid twice, even after a restart.
      const key = `rent:${building}:${player}:${deed.collectedAt}`;
      const next = { ...deed, collectedAt: now };
      const result = paid(transfer(book, key, 'property', world, player, amount), amount, next);
      if (result.ok) keep(next);
      return result;
    },
    /** Raises the rent for good. What has already gathered stays as it was. */
    renovate(player: string, building: string, now: number): Dealt {
      const deed = deeds.get(building);
      if (deed?.owner !== player) return { ok: false, why: 'not-yours' };
      const level = deed.level ?? 0;
      if (level >= PROPERTY.renovations) return { ok: false, why: 'renovated' };
      const cost = renovationCost(deed.price);
      // The time waited shrinks as the rent grows, so what is due does not.
      const waited = Math.max(0, Math.min(PROPERTY.keepDays * DAY, now - deed.collectedAt));
      const share = rentPerDay(deed.price, level) / rentPerDay(deed.price, level + 1);
      const next = { ...deed, level: level + 1, collectedAt: Math.ceil(now - waited * share) };
      // The time is in the key: a renovation the store lost can be paid for again.
      const key = `renovate:${building}:${player}:${now}`;
      const result = paid(transfer(book, key, 'repair', player, worldAccount('repair'), cost), cost, next);
      if (result.ok) keep(next);
      return result;
    },
    /** A player who is not kept (a guest) gives everything up. */
    release(player: string): string[] {
      const gone = owned(player);
      for (const d of gone) drop(d);
      holdings.delete(player);
      return gone.map((d) => d.building);
    },
  };
}
