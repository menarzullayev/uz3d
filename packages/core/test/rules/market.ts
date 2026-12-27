// A few houses, two players with money standing at the first one, and a clock that is moved by hand.
import {
  type Building,
  type Change,
  createPlay,
  newProgress,
  type PlayCommand,
  type PlayEvent,
  playCommand,
  playEvent,
  streetsOf,
} from '../../src/rules/index.ts';

export const DAY = 86_400_000;
export const START = Date.UTC(2027, 4, 3, 6);
/** A square house of `side` metres with its west wall at x. */
export const house = (id: string, x: number, side = 10, z = 0): Building => ({
  id,
  outline: [x, z, x + side, z, x + side, z + side, x, z + side],
  height: 3.2,
});
export const houses = [house('a', 0), house('b', 100), house('c', 200), house('d', 300), house('e', 8000)];

/** Players 1 and 2, each with `balance`, standing at house a. */
export function market(
  balance = 100_000_000,
  deeds: Change['deed'][] = [],
  keepsBusiness = false,
  keepsRenovation = true,
  city = houses,
) {
  const sent: Record<number, PlayEvent[]> = { 1: [], 2: [] };
  const stored: Change[] = [];
  let now = START;
  const play = createPlay({
    streets: streetsOf([{ line: [0, 0, 100, 0] }]),
    send: (id, events) => sent[id].push(...events),
    store: (c) => stored.push(c),
    random: () => 0.5,
    newId: () => 'job',
    buildings: city,
    deeds: deeds.map((d) => d!),
    keepsBusiness,
    keepsRenovation,
  });
  const cars = [1, 2].map((id) => {
    const car = { x: -5, z: 5, speed: 0, yaw: 0, moved: START };
    play.join(id, `p${id}`, car, { balance, progress: newProgress(), guest: id === 2 });
    return car;
  });
  const say = (id: number, cmd: PlayCommand) => {
    const from = sent[id].length;
    play.command(id, playCommand.parse(cmd), now);
    const events = sent[id].slice(from);
    for (const e of events) playEvent.parse(e);
    return events;
  };
  const of = <T extends PlayEvent['type']>(events: PlayEvent[], type: T) =>
    events.find((e) => e.type === type) as Extract<PlayEvent, { type: T }>;
  const balanceOf = (id: number) => of(say(id, { type: 'me' }), 'me').balance;
  const refused = (id: number, cmd: PlayCommand) => of(say(id, cmd), 'refused')?.code;
  const buy = (id: number, building: string) => say(id, { type: 'property', do: 'buy', building });
  const pass = (ms: number) => {
    now += ms;
  };
  /** What a player is told while `act` runs, each checked as the client reads it. */
  const hear = (id: number, act: () => void) => {
    const from = sent[id].length;
    act();
    return sent[id].slice(from).map((e) => playEvent.parse(e));
  };
  return { play, cars, say, hear, of, balanceOf, refused, buy, pass, stored };
}
