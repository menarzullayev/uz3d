// Long nard, as played over tea: both sides go the same way round, nobody is hit, a held point is closed to the
// other, one checker a turn leaves the head, and six in a row may not shut the other in altogether.

/** 0: the player, 1: the keeper. */
export type Side = 0 | 1;
/** Checkers by how far they have come: [0] the head, 23 the last point, [24] borne off. Each counts from its own head. */
export type Board = readonly [readonly number[], readonly number[]];
export interface Turn {
  side: Side;
  /** Still to be played. */
  dice: readonly number[];
  /** How many more may leave the head. */
  head: number;
}
export interface Move {
  from: number;
  die: number;
}

const OFF = 24;
const home = () => Array.from({ length: 25 }, (_, p) => (p ? 0 : 15));
export const start = (): Board => [home(), home()];
/** The same point, counted from the other head. */
export const facing = (p: number) => (p + 12) % 24;

/** `first`: the side has not moved yet, when a double 3, 4 or 6 takes two from the head. */
export function turnOf(side: Side, [a, b]: readonly [number, number], first: boolean): Turn {
  return {
    side,
    dice: a === b ? [a, a, a, a] : [a, b],
    head: first && a === b && [3, 4, 6].includes(a) ? 2 : 1,
  };
}

export function after(board: Board, side: Side, { from, die }: Move): Board {
  const mine = [...board[side]];
  mine[from]--;
  mine[Math.min(from + die, OFF)]++;
  return side ? [board[0], mine] : [mine, board[1]];
}

/** Whether six in a row are held with none of the other side past them. */
function shuts(mine: readonly number[], other: readonly number[]) {
  for (let s = 0; s < 24; s++) {
    if (![0, 1, 2, 3, 4, 5].every((k) => mine[(s + k) % 24])) continue;
    const t = facing(s); // where the other side meets the six
    // A six across the other's finish and start has nobody past it but those already off.
    const past = (p: number) => p === OFF || p > t + 5;
    if (!other.some((n, p) => n && past(p))) return true;
  }
  return false;
}

function allowed(board: Board, turn: Turn, { from, die }: Move) {
  const mine = board[turn.side];
  const other = board[1 - turn.side];
  if (from >= OFF || !mine[from] || (from === 0 && !turn.head)) return false;
  const to = from + die;
  // Off the board only with all at home, and from nearer than the die asks only when none is farther back.
  if (to >= OFF) return !mine.slice(0, 18).some(Boolean) && (to === OFF || !mine.slice(18, from).some(Boolean));
  return !other[facing(to)] && !shuts(after(board, turn.side, { from, die })[turn.side], other);
}

const spend = (turn: Turn, { from, die }: Move): Turn => {
  const dice = [...turn.dice];
  dice.splice(dice.indexOf(die), 1);
  return { side: turn.side, dice, head: turn.head - (from === 0 ? 1 : 0) };
};

/** Every move of one die that the rules of a single move allow. */
function singles(board: Board, turn: Turn): Move[] {
  const out: Move[] = [];
  for (const die of new Set(turn.dice))
    for (let from = 0; from < OFF; from++) if (allowed(board, turn, { from, die })) out.push({ from, die });
  return out;
}

/** How many of the dice can still be played. */
function most(board: Board, turn: Turn): number {
  let best = 0;
  for (const move of singles(board, turn)) {
    best = Math.max(best, 1 + most(after(board, turn.side, move), spend(turn, move)));
    if (best === turn.dice.length) break;
  }
  return best;
}

/** The moves that may be made now: as many dice as can be must be played, and of one only, the larger. */
export function moves(board: Board, turn: Turn): Move[] {
  const n = most(board, turn);
  const out = singles(board, turn).filter((move) => 1 + most(after(board, turn.side, move), spend(turn, move)) === n);
  if (n !== 1 || turn.dice.length !== 2) return out;
  const larger = Math.max(...out.map((move) => move.die));
  return out.filter((move) => move.die === larger);
}

export const play = (board: Board, turn: Turn, move: Move) =>
  [after(board, turn.side, move), spend(turn, move)] as const;

export const won = (board: Board): Side | undefined =>
  board[0][OFF] === 15 ? 0 : board[1][OFF] === 15 ? 1 : undefined;

/** How good a position is for a side: points held, above all in the other's way, few on the head, checkers off. */
function worth(board: Board, side: Side) {
  const mine = board[side];
  const other = board[1 - side];
  let score = 30 * mine[OFF] - 2 * mine[0];
  for (let p = 0; p < 24; p++) {
    score += p * mine[p];
    if (!p || !mine[p]) continue;
    const t = facing(p);
    const coming = [1, 2, 3, 4, 5, 6].some((d) => t - d >= 0 && other[t - d]);
    score += 4 + (coming ? 3 : 0) - (p < 18 ? Math.max(0, mine[p] - 2) : 0);
  }
  return score;
}

/** The keeper's turn: the moves that end in the best position, one after another. */
export function choose(board: Board, turn: Turn): Move[] {
  const seen = new Set<string>();
  let best: Move[] = [];
  let score = Number.NEGATIVE_INFINITY;
  const look = (b: Board, t: Turn, made: Move[]) => {
    const next = moves(b, t);
    if (!next.length) {
      const s = worth(b, t.side);
      if (s > score) [best, score] = [made, s];
      return;
    }
    for (const move of next) {
      const [b2, t2] = play(b, t, move);
      const key = `${b2[t.side]} ${t2.dice.length}`;
      if (seen.has(key)) continue;
      seen.add(key);
      look(b2, t2, [...made, move]);
    }
  };
  look(board, turn, []);
  return best;
}

/** Where the checkers moved in a turn started and where they ended up, in the mover's own count. */
export function trail(done: readonly Move[]) {
  const from = new Set<number>();
  const to: number[] = []; // one entry for every checker: two may stop at the same point
  for (const m of done) {
    // A checker that goes on from where it has just arrived did not start there.
    const at = to.indexOf(m.from);
    if (at < 0) from.add(m.from);
    else to.splice(at, 1);
    if (m.from + m.die < OFF) to.push(m.from + m.die);
  }
  return { from, to: new Set(to) };
}
