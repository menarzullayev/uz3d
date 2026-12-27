// The way to a place or a friend, asked from the album and the friends list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLACES, type PlayCommand, type PlayEvent } from '../../src/rules/index.ts';
import { town } from './town.ts';

type Way = Extract<PlayEvent, { type: 'way' }>;
const SQUARE = PLACES.find((p) => p.code === 'amir-temur')!;
const GATE = PLACES.find((p) => p.code === 'gate-kokand')!;

function setup() {
  const t = town({ found: [], photos: [] });
  t.car.x = 600;
  t.car.z = 600;
  const ask = (cmd: Omit<Extract<PlayCommand, { type: 'way' }>, 'type'>) => {
    t.wait(2);
    const from = t.sent.length;
    t.play.command(1, { type: 'way', ...cmd } as PlayCommand, t.at());
    t.step();
    const news = t.sent.slice(from);
    return {
      way: news.find((e): e is Way => e.type === 'way'),
      refused: news.flatMap((e) => (e.type === 'refused' ? [e.code] : []))[0],
    };
  };
  return { ...t, ask };
}

test('the way to a sight ends by it, along the roads', () => {
  const { way } = setup().ask({ code: SQUARE.code });
  assert.deepEqual(way!.target, [Math.round(SQUARE.x), Math.round(SQUARE.z)]);
  assert.equal(way!.code, SQUARE.code);
  const [x, z] = way!.route.slice(-2);
  assert.ok(Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.reach, `${x} ${z}`);
});

test('a gate not yet found has no way to it, nor has a place that does not exist', () => {
  const t = setup();
  assert.deepEqual(t.ask({ code: GATE.code }), { way: undefined, refused: 'not-found' });
  assert.equal(t.ask({ code: 'nowhere' }).refused, 'not-found');
  assert.equal(t.ask({ friend: 7 }).refused, 'not-found');
});

test('the way is not looked up on every press', () => {
  const t = setup();
  t.ask({ code: SQUARE.code });
  const again = () => t.play.command(1, { type: 'way', code: SQUARE.code }, t.at());
  again(); // one press right after another still counts
  assert.deepEqual(t.refusals(), []);
  again();
  assert.deepEqual(t.refusals(), ['wait']);
  assert.ok(t.ask({ code: SQUARE.code }).way);
});

test('the way to a friend goes where they are, and to nobody else', () => {
  const t = setup();
  t.play.leave(1);
  t.play.join(1, 'p', t.car, { album: { found: [], photos: [] }, friends: ['p2'] });
  const friend = t.enter();
  friend.car.x = -300;
  friend.car.z = 400;
  const stranger = t.enter();
  assert.deepEqual(t.ask({ friend: friend.id }).way!.target, [-300, 400]);
  assert.equal(t.ask({ friend: stranger.id }).refused, 'not-found');
});

test('no more than two ways are looked up in a tick, the others wait their turn', () => {
  const t = setup();
  const others = [t.enter(), t.enter()];
  for (const id of [1, ...others.map((o) => o.id)]) t.play.command(id, { type: 'way', code: SQUARE.code }, t.at());
  const told = () => [t.sent, ...others.map((o) => o.sent)].map((sent) => sent.some((e) => e.type === 'way'));
  t.step();
  assert.deepEqual(told(), [true, true, false]);
  t.step();
  assert.deepEqual(told(), [true, true, true]);
});
