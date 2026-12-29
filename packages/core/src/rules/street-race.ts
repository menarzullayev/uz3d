/** What a street race (several cars, judged by the server's race feature) is worth. */
export const STREET_RACE = {
  /** For the first three places, söm. */
  prizes: [30_000, 20_000, 10_000],
  /** Paid finishes of one player in a day: a second account must not make a race a money tap. */
  daily: 3,
} as const;

/** Only a place with somebody behind it is paid: one driver is no race, and the last wins nothing. */
export const streetPrize = (place: number, entrants: number): number =>
  place < entrants ? (STREET_RACE.prizes[place - 1] ?? 0) : 0;
