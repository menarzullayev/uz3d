import assert from 'node:assert/strict';
import { test } from 'node:test';
import { random } from '../../src/people/looks.ts';
import {
  after,
  type Board,
  choose,
  facing,
  moves,
  play,
  type Side,
  start,
  trail,
  turnOf,
  won,
} from '../../src/people/nard.ts';

/** A board from progress: count of each side. */
const board = (...sides: Record<number, number>[]) =>
  sides.map((side) => Array.from({ length: 25 }, (_, p) => side[p] ?? 0)) as unknown as Board;
const froms = (list: { from: number; die: number }[]) => list.map((m) => `${m.from}+${m.die}`).sort();

test('one checker a turn leaves the head; a first double three, four or six, two', () => {
  const [a] = play(start(), turnOf(0, [2, 5], true), { from: 0, die: 2 });
  assert.deepEqual(froms(moves(a, turnOf(0, [2, 5], true))).includes('0+5'), true);
  const [b, turn] = play(start(), turnOf(0, [2, 5], true), { from: 0, die: 2 });
  assert.deepEqual(froms(moves(b, turn)), ['2+5']);
  let [c, t] = [start(), turnOf(0, [3, 3], true)];
  [c, t] = play(c, t, { from: 0, die: 3 });
  assert.ok(froms(moves(c, t)).includes('0+3'), 'a second from the head');
  [c, t] = play(c, t, { from: 0, die: 3 });
  assert.ok(!froms(moves(c, t)).includes('0+3'), 'but no third');
  assert.equal(turnOf(0, [3, 3], false).head, 1);
  assert.equal(turnOf(0, [2, 2], true).head, 1);
});

test('a point the other holds is closed', () => {
  // The other stands 5 points ahead of the head, as the mover counts.
  const b = board({ 0: 15 }, { [facing(5)]: 1, 0: 14 });
  assert.deepEqual(froms(moves(b, turnOf(0, [5, 2], false))), ['0+2']);
});

test('as many dice as can be are played, and of one only the larger', () => {
  // From 2 nothing further: 2+6 and 2+3 are closed after either die.
  const b = board({ 2: 1, 24: 14 }, { [facing(8)]: 1, [facing(5)]: 1, 0: 13 });
  assert.deepEqual(froms(moves(b, turnOf(0, [6, 3], false))), []);
  const one = board({ 2: 1, 24: 14 }, { [facing(11)]: 1, 0: 14 });
  assert.deepEqual(froms(moves(one, turnOf(0, [6, 3], false))), ['2+6']);
});

test('a move that would leave the other die unplayable is not offered', () => {
  // Checkers at 2 and 10; 8 and 17 are closed. After 10+1 neither can go six further.
  const b = board({ 2: 1, 10: 1, 24: 13 }, { [facing(8)]: 1, [facing(17)]: 1, 0: 13 });
  assert.deepEqual(froms(moves(b, turnOf(0, [6, 1], false))), ['10+6', '2+1']);
});

test('bearing off needs everybody home; a larger die takes the farthest back', () => {
  assert.deepEqual(
    froms(moves(board({ 10: 1, 20: 1, 24: 13 }, { 0: 15 }), turnOf(0, [4, 4], false))).includes('20+4'),
    false,
  );
  const b = board({ 19: 1, 22: 1, 24: 13 }, { 0: 15 });
  assert.deepEqual(froms(moves(b, turnOf(0, [6, 1], false))).sort(), ['19+1', '19+6', '22+1']);
  assert.equal(won(after(board({ 23: 1, 24: 14 }, { 0: 15 }), 0, { from: 23, die: 1 })), 0);
});

test('six in a row may not shut every checker of the other behind it', () => {
  // The mover holds 3..7 and would close 2..7 while all of the other are still behind.
  const mine = { 1: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 0: 9 };
  const behind = board(mine, { 0: 15 });
  assert.ok(!froms(moves(behind, turnOf(0, [1, 6], false))).includes('1+1'));
  // One of the other past the six (at its own count, beyond facing(7)): allowed.
  const past = board(mine, { [facing(7) + 1]: 1, 0: 14 });
  assert.ok(froms(moves(past, turnOf(0, [1, 6], false))).includes('1+1'));
  // Six across the other's finish and start (9 to 14 here): a checker between them has not passed.
  const across = board({ 8: 1, 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 0: 9 }, { 10: 15 });
  assert.ok(!froms(moves(across, turnOf(0, [1, 6], false))).includes('8+1'));
});

test('whole games by the rules end with a winner, and nobody ever shares a point', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const rnd = random(seed);
    const die = () => 1 + Math.floor(rnd() * 6);
    let b = start();
    let turns = 0;
    for (; won(b) === undefined && turns < 400; turns++) {
      const side = (turns % 2) as Side;
      let turn = turnOf(side, [die(), die()], turns < 2);
      for (const move of choose(b, turn)) {
        assert.ok(moves(b, turn).some((m) => m.from === move.from && m.die === move.die));
        [b, turn] = play(b, turn, move);
      }
      assert.deepEqual(moves(b, turn), [], 'the whole turn is played');
      for (let p = 0; p < 24; p++) assert.ok(!(b[0][p] && b[1][facing(p)]), `both on a point after turn ${turns}`);
      for (const s of b)
        assert.equal(
          s.reduce((n, c) => n + c, 0),
          15,
        );
    }
    assert.ok(won(b) !== undefined, `game ${seed}: ${turns} turns`);
  }
});

test('the trail of a turn: where its checkers set out and where they stopped', () => {
  const marks = (done: [number, number][]) => {
    const { from, to } = trail(done.map(([f, die]) => ({ from: f, die })));
    return [[...from], [...to].sort((a, b) => a - b)];
  };
  // One checker goes on: only its start and its end.
  assert.deepEqual(
    marks([
      [0, 3],
      [3, 2],
    ]),
    [[0], [5]],
  );
  // Two checkers leave the head.
  assert.deepEqual(
    marks([
      [0, 3],
      [0, 2],
    ]),
    [[0], [2, 3]],
  );
  // Two reach one point and one of them goes on: the other is still there to be seen.
  assert.deepEqual(
    marks([
      [5, 3],
      [5, 3],
      [8, 3],
    ]),
    [[5], [8, 11]],
  );
  // Borne off: nowhere to mark as reached.
  assert.deepEqual(marks([[20, 6]]), [[20], []]);
});
