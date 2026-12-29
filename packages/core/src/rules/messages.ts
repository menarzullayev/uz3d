/**
 * What the play rules say to the client and hear from it. The protocol carries them as one slow message type,
 * so a new job or shop only changes this file.
 */
import { z } from 'zod';
import { BUSINESS_KINDS } from './business.ts';
import { DAILY_CODES } from './daily.ts';
import { EVENT_CODES } from './events.ts';
import { FINE_KINDS } from './fines.ts';
import { FOOD_CODES } from './food.ts';
import { REASONS } from './ledger.ts';
import { PAINT_CODES, PRIZE_CODES } from './shop.ts';
import { SOCIAL } from './social.ts';
import { PASSENGER_CODES, RIDE_CODES } from './taxi.ts';

const whole = z.number().int();
const job = z.enum(['taxi', 'delivery', 'bus', 'race']);

const social = [
  z.object({ type: z.literal('social'), do: z.literal('friend') }),
  z.object({
    type: z.literal('social'),
    do: z.literal('gift'),
    id: z.number().int().nonnegative(),
    amount: z.number().int().min(SOCIAL.least).max(SOCIAL.most),
  }),
  z.object({ type: z.literal('social'), do: z.literal('unfriend'), id: z.number().int().nonnegative() }),
] as const;

export const playCommand = z.union([
  z.object({ type: z.literal('me') }),
  z.object({ type: z.literal('shop'), do: z.enum(['look', 'box']) }),
  z.object({ type: z.literal('shop'), do: z.literal('buy'), code: z.enum(PAINT_CODES) }),
  ...social,
  z.object({ type: z.literal('job'), kind: job, do: z.enum(['ask', 'accept', 'cancel']) }),
  z.object({ type: z.literal('photo') }),
  /** The way along the roads to a place on the map or to a friend. */
  z.object({ type: z.literal('way'), code: z.string().max(40) }),
  z.object({ type: z.literal('way'), friend: z.number().int().nonnegative() }),
  z.object({ type: z.literal('way'), building: z.string().max(40) }),
  /** From the map to a place already found, for a fare. */
  z.object({ type: z.literal('travel'), code: z.string().max(40) }),
  /** The building the car stands by. */
  z.object({ type: z.literal('property'), do: z.literal('look') }),
  z.object({ type: z.literal('property'), do: z.enum(['buy', 'sell', 'renovate']), building: z.string().max(40) }),
  /** The rent and the takings of everything owned. */
  z.object({ type: z.literal('property'), do: z.literal('collect') }),
  /** In an owned building: supplies for the hours shown, one more pair of hands, or a business of a kind. */
  z.object({ type: z.literal('business'), do: z.literal('supply'), building: z.string().max(40), hours: whole }),
  z.object({ type: z.literal('business'), do: z.literal('hire'), building: z.string().max(40) }),
  z.object({
    type: z.literal('business'),
    do: z.literal('open'),
    building: z.string().max(40),
    kind: z.enum(BUSINESS_KINDS),
  }),
]);
export type PlayCommand = z.infer<typeof playCommand>;

/** Another building round about, as offered. */
const nearby = z.object({ id: z.string(), price: whole, metres: whole });
export const playEvent = z.discriminatedUnion('type', [
  // A sight not yet found, a short turn off the way: said as the car comes up to it. `taxi`: the passenger says it.
  z.object({
    type: z.literal('sight'),
    code: z.string(),
    side: z.enum(['left', 'right']),
    taxi: z.boolean().optional(),
  }),
  // The day's three tasks: told on arrival and whenever they move. `mine` is the player's part of the shared one.
  z.object({
    type: z.literal('daily'),
    day: z.number().int().nonnegative(),
    tasks: z
      .array(
        z.object({
          code: z.enum(DAILY_CODES),
          done: z.number().int().nonnegative(),
          of: z.number().int().positive(),
          paid: z.boolean(),
          mine: z.number().int().nonnegative().optional(),
        }),
      )
      .length(3),
  }),
  /** What `way` asked for: the place or friend it leads to, where that is, and the roads there. */
  z.object({
    type: z.literal('way'),
    code: z.string().optional(),
    friend: whole.optional(),
    building: z.string().optional(),
    target: z.tuple([z.number(), z.number()]),
    route: z.array(z.number()),
    heights: z.array(z.number()).optional(),
  }),
  z.object({ type: z.literal('me'), balance: whole, xp: whole, level: whole }),
  /** Friends online and where they are; `ask` says that somebody close enough may be asked. */
  z.object({
    type: z.literal('friends'),
    list: z.array(z.object({ id: whole, x: z.number(), z: z.number() })),
    ask: z.boolean(),
  }),
  /** `from`, with `asked-you` alone: the number of who asks, as in `seen`. */
  z.object({ type: z.literal('friend'), state: z.enum(['asked', 'asked-you', 'friends']), from: whole.optional() }),
  z.object({ type: z.literal('money'), delta: whole, balance: whole, reason: z.enum(REASONS) }),
  /**
   * A road offence and what was taken for it, soums: nothing when the day's most is paid or the wallet is empty, or,
   * with `hint`, when the player is new.
   */
  z.object({ type: z.literal('fine'), kind: z.enum(FINE_KINDS), amount: whole, hint: z.boolean().optional() }),
  z.object({ type: z.literal('xp'), gained: whole, total: whole }),
  /** The hashar of one's mahalla this week: jobs done of those needed, and whether it has been shared out. */
  z.object({ type: z.literal('mahalla'), done: whole, jobs: whole, paid: z.boolean() }),
  /** The colours for sale, and the box with the chance of each colour and what has been spent on boxes. */
  z.object({
    type: z.literal('shop'),
    prizes: z.array(z.object({ code: z.enum(PRIZE_CODES), color: whole, owned: z.boolean() })),
    paints: z.array(z.object({ code: z.enum(PAINT_CODES), color: whole, price: whole, owned: z.boolean() })),
    box: z.object({
      price: whole,
      perDay: whole,
      perMonth: whole,
      spentDay: whole,
      spentMonth: whole,
      odds: z.array(z.tuple([z.enum(PAINT_CODES), z.number()])),
      closed: z.enum(['box-age', 'shop-not-yet', 'box-empty', 'box-day', 'box-month']).optional(),
      /** The buyer's own openings, with what proves each (see shop.ts). */
      history: z
        .array(
          z.object({
            at: z.number(),
            price: whole,
            table: z.string(),
            roll: z.number(),
            // Not the colours of today: one refused here would lose the whole shop.
            pool: z.array(z.string().max(32)),
            code: z.string().max(32),
          }),
        )
        .optional(),
    }),
  }),
  /** What a box gave. */
  z.object({ type: z.literal('paint'), code: z.enum(PAINT_CODES) }),
  /** A colour won: see shop.ts. */
  z.object({ type: z.literal('prize'), code: z.enum(PRIZE_CODES) }),
  z.object({ type: z.literal('level'), level: whole }),
  /** The holidays on now: said when this changes, and with `me` when any is on. */
  z.object({ type: z.literal('events'), on: z.array(z.enum(EVENT_CODES)) }),
  z.object({
    type: z.literal('job'),
    kind: job,
    state: z.enum(['offered', 'accepted', 'picked_up', 'done', 'failed', 'cancelled']),
    /** A second parcel to take on the way, and what it pays. */
    side: z.object({ at: z.tuple([z.number(), z.number()]), fare: whole, taken: z.boolean() }).optional(),
    /** Where to go now: x, z. */
    target: z.tuple([z.number(), z.number()]),
    /** The way there by road from where the car was, x, z, x, z, ... */
    route: z.array(z.number()),
    /** The road's height at each point of the route, m: over a bridge it is not the ground's. */
    heights: z.array(z.number()).optional(),
    fare: whole,
    /** What a food delivery carries, and the seconds until it starts to cool. */
    food: z.enum(FOOD_CODES).optional(),
    hot: whole.optional(),
    /** A taxi order's kind and passenger; `jolts` and `rushed` count what the passenger remarks on. */
    ride: z.enum(RIDE_CODES).optional(),
    who: z.enum(PASSENGER_CODES).optional(),
    jolts: whole.optional(),
    rushed: whole.optional(),
    /** Paid for fuel, when done. */
    fuel: whole.optional(),
    /** Absent for a job without a time limit: the first of its kind. */
    secondsLeft: whole.optional(),
    /** m/s: below this the client's own clock waits too, as the server's does. */
    pace: whole.optional(),
    /** Parcels only: fragile ones pay more and break sooner. `condition` is percent. */
    fragile: z.boolean().optional(),
    condition: whole.optional(),
    /** A meal: how warm it is, percent. `condition` is then how whole it is. */
    heat: whole.optional(),
    /** Bus stops and race gates: which is next, of how many. */
    stop: whole.optional(),
    stops: whole.optional(),
    passengers: whole.optional(),
    place: whole.optional(),
    earned: whole.optional(),
    rating: whole.optional(),
    tip: whole.optional(),
    why: z.enum(['expired', 'too-late', 'too-fast', 'broken', 'missed-start']).optional(),
  }),
  /** `near` comes with `no-building` in a park or a square: a free one round about to be shown the way to. */
  z.object({ type: z.literal('refused'), code: z.string().max(40), near: nearby.optional() }),
  /** An owned building's business; no `kind` while there is none. `supplies` is in hours, `till` waits to be taken. */
  z.object({
    type: z.literal('business'),
    building: z.string(),
    kind: z.enum(BUSINESS_KINDS).optional(),
    staff: whole,
    supplies: whole,
    till: whole,
  }),
  /** What a newcomer may do next, with the way there when it is a place; no `step` once there is nothing to show. */
  z.object({
    type: z.literal('goal'),
    step: z.enum(['find', 'photo', 'job']).optional(),
    target: z.tuple([z.number(), z.number()]).optional(),
    route: z.array(z.number()).optional(),
  }),
  /** The whole album and every place that may be shown on a map: all sights, and the gates already found. */
  z.object({
    type: z.literal('album'),
    places: z.array(
      z.object({ code: z.string(), x: z.number(), z: z.number(), found: z.boolean(), photo: z.boolean() }),
    ),
    gates: whole,
    gatesTotal: whole,
  }),
  z.object({ type: z.literal('found'), code: z.string(), x: z.number(), z: z.number() }),
  /** A hidden gate is near: 1 warm, 2 hot, 0 cold again. */
  z.object({ type: z.literal('warm'), level: whole }),
  z.object({
    type: z.literal('building'),
    id: z.string(),
    /** Closed outline x, z, x, z, ... */
    outline: z.array(z.number()),
    price: whole,
    rentPerDay: whole,
    /** What the city pays to take it back, and rent waiting. */
    resale: whole,
    due: whole,
    owner: z.enum(['free', 'mine', 'taken']),
    /** Times renovated, and in an owned building what the next time costs. */
    level: whole.optional(),
    renovate: whole.optional(),
    /** When this one is too dear or taken: another round about, within the viewer's means or the nearest to them. */
    near: nearby.optional(),
  }),
  /** Everything owned, and how much more may be. */
  z.object({
    type: z.literal('estate'),
    /** `wait`: seconds until its rent may be collected. */
    owned: z.array(
      z.object({ id: z.string(), x: z.number(), z: z.number(), rentPerDay: whole, due: whole, wait: whole }),
    ),
    limit: whole,
    /** How many of them have a business: there is a most of those too. */
    businesses: whole,
  }),
  /** The picture is of this place; the client keeps the image itself. */
  z.object({ type: z.literal('photo'), code: z.string(), first: z.boolean() }),
]);
export type PlayEvent = z.infer<typeof playEvent>;
