/**
 * What kind of taxi ride is ordered and who is riding. A passenger's nature changes how the driving is judged and what
 * is tipped; the kind of ride changes the fare. A newcomer's rides are plain: these come from the second level on.
 */

/** `fast` and `harsh` weigh what frightens: above 1 it costs stars sooner. `weight` is how often it is ordered. */
export const RIDES = {
  economy: { pay: 1, fast: 1, harsh: 1, weight: 10, level: 2 },
  comfort: { pay: 1.2, fast: 1, harsh: 2, weight: 3, level: 4 },
  women: { pay: 1.1, fast: 1.5, harsh: 1.5, weight: 2, level: 3 },
  family: { pay: 1.15, fast: 2, harsh: 1.5, weight: 2, level: 3 },
  intercity: { pay: 1, fast: 1, harsh: 1, weight: 1, level: 5 },
  night: { pay: 1.2, fast: 1, harsh: 1, weight: 8, level: 3 },
  /** A small parcel and nobody to talk or tip: it only must not be thrown about. */
  parcel: { pay: 0.85, fast: 0, harsh: 2, weight: 3, level: 2 },
} as const;
export type RideCode = keyof typeof RIDES;
export const RIDE_CODES = Object.keys(RIDES) as [RideCode, ...RideCode[]];

/** `hurry` shortens or lengthens the time the passenger finds acceptable; `tip` multiplies what the stars earn. */
export const PASSENGERS = {
  hurried: { hurry: 0.8, fast: 0, harsh: 1, tip: 1.3 },
  chatty: { hurry: 1, fast: 1, harsh: 1, tip: 1.2 },
  quiet: { hurry: 1, fast: 1, harsh: 1, tip: 1 },
  timid: { hurry: 1.4, fast: 2, harsh: 2, tip: 1.2 },
  tourist: { hurry: 1.5, fast: 1, harsh: 1, tip: 1.5 },
  teahouse: { hurry: 1.5, fast: 1, harsh: 1, tip: 1.1 },
  elder: { hurry: 1.3, fast: 2, harsh: 2, tip: 1 },
  student: { hurry: 1, fast: 0.5, harsh: 1, tip: 0.5 },
  business: { hurry: 0.85, fast: 1, harsh: 1.5, tip: 1.4 },
  bride: { hurry: 1, fast: 1, harsh: 2, tip: 1.5 },
  trader: { hurry: 1, fast: 1, harsh: 1, tip: 0.8 },
  musician: { hurry: 1.2, fast: 1, harsh: 2, tip: 1 },
  fan: { hurry: 0.9, fast: 0.5, harsh: 0.5, tip: 1 },
  doctor: { hurry: 0.8, fast: 1, harsh: 1, tip: 1.2 },
} as const;
export type PassengerCode = keyof typeof PASSENGERS;
export const PASSENGER_CODES = Object.keys(PASSENGERS) as [PassengerCode, ...PassengerCode[]];

/** A tip is never more than this share of the fare, however grateful the passenger. */
export const MOST_TIP = 0.3;
/** What is tipped of what a passenger would give: in whole 500s, never past the cap. */
export const cappedTip = (fare: number, liked: number) =>
  Math.min(Math.round(liked / 500), Math.floor((fare * MOST_TIP) / 500)) * 500;
/** Between cities and districts far apart, m by road. */
export const INTERCITY = { short: 5000, long: 10_000 } as const;
/** Tashkent's hours when night rides are ordered. */
export const isNight = (now: number) => {
  const hour = Math.floor((now + 5 * 3_600_000) / 3_600_000) % 24;
  return hour >= 22 || hour < 5;
};

export interface TaxiOrder {
  ride: RideCode;
  /** Absent for a parcel. */
  who?: PassengerCode;
}

/** The order waiting for this driver: asking again does not change it, unless its night has ended. */
export function standingOrder(
  held: TaxiOrder | undefined,
  level: number,
  now: number,
  random: () => number,
): TaxiOrder | undefined {
  return held && (held.ride !== 'night' || isNight(now)) ? held : taxiOrder(level, now, random);
}

/** What is ordered of a driver of this level now; nothing for a newcomer, whose rides are plain. */
export function taxiOrder(level: number, now: number, random: () => number): TaxiOrder | undefined {
  const night = isNight(now);
  const open = RIDE_CODES.filter((c) => level >= RIDES[c].level && (c !== 'night' || night));
  if (!open.length) return;
  let roll = random() * open.reduce((sum, c) => sum + RIDES[c].weight, 0);
  const ride = open.find((c) => (roll -= RIDES[c].weight) < 0) ?? open[0];
  if (ride === 'parcel') return { ride };
  return { ride, who: PASSENGER_CODES[Math.floor(random() * PASSENGER_CODES.length)] };
}
