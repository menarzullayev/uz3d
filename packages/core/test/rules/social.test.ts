// Meeting: friends by both asking, gifts between friends within limits, company at work.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Car,
  type Change,
  createPlay,
  newProgress,
  PLACES,
  type PlayCommand,
  type PlayEvent,
  playCommand,
  playEvent,
  SOCIAL,
  streetsOf,
  xpFor,
} from '../../src/rules/index.ts';
import { ride, START, town } from './town.ts';

const DAY = 86_400_000;

/** Players 1, 2, 3 in a row 5 m apart, each with money and the level for gifts. */
function meeting(o: { adults?: boolean[]; xp?: number; balance?: number } = {}) {
  const sent: Record<number, PlayEvent[]> = { 1: [], 2: [], 3: [], 4: [] };
  const stored: Change[] = [];
  let now = START;
  /** Who has blocked whom, as `from>to`. */
  const blocks = new Set<string>();
  const play = createPlay({
    blocked: (a, b) => blocks.has(`${a}>${b}`) || blocks.has(`${b}>${a}`),
    streets: streetsOf([{ line: [0, 0, 100, 0] }]),
    send: (id, events) => sent[id].push(...events),
    store: (c) => stored.push(c),
    random: () => 0.5,
    newId: () => 'job',
  });
  const cars: Car[] = [];
  const join = (id: number, guest = false, friends?: string[], visitor = false) => {
    const car = { x: id * 5, z: 0, speed: 0, yaw: 0, moved: START };
    cars[id] = car;
    const progress = { ...newProgress(), xp: o.xp ?? xpFor(SOCIAL.giftLevel) };
    const adult = o.adults?.[id - 1] ?? true;
    // Every place is already found, so that nothing is earned by standing there.
    const album = { found: PLACES.map((p) => p.code), photos: [] };
    play.join(id, `p${id}`, car, { balance: o.balance ?? 1_000_000, progress, album, guest, adult, friends, visitor });
  };
  for (const id of [1, 2, 3]) join(id);
  const say = (id: number, cmd: PlayCommand) => {
    const from = sent[id].length;
    play.command(id, playCommand.parse(cmd), now);
    return sent[id].slice(from);
  };
  const last = <T extends PlayEvent['type']>(id: number, type: T) =>
    sent[id].findLast((e) => e.type === type) as Extract<PlayEvent, { type: T }> | undefined;
  const refused = (id: number, cmd: PlayCommand) =>
    say(id, cmd).flatMap((e) => (e.type === 'refused' ? [e.code] : []))[0];
  const ask = (id: number) => say(id, { type: 'social', do: 'friend' });
  const give = (id: number, amount: number, to = id === 2 ? 1 : 2) =>
    refused(id, { type: 'social', do: 'gift', id: to, amount });
  /** Only 1 and 2 near each other. */
  const befriend = () => {
    cars[3].x = 500;
    ask(1);
    ask(2);
  };
  const balanceOf = (id: number) =>
    (say(id, { type: 'me' }).find((e) => e.type === 'me') as { balance: number }).balance;
  const pass = (ms: number) => {
    now += ms;
    play.tick(now);
  };
  const check = () => {
    for (const events of Object.values(sent)) for (const e of events) playEvent.parse(e);
  };
  return { play, cars, say, last, refused, ask, give, befriend, balanceOf, pass, stored, sent, join, check, blocks };
}

test('whoever stands near is noticed across any line the city is divided by', () => {
  const m = meeting();
  for (const [a, b] of [
    [19.9, 20.1],
    [-0.1, 0.1],
    [-25, -6],
  ]) {
    m.cars[1].x = a!;
    m.cars[1].z = a!;
    m.cars[2].x = b!;
    m.cars[2].z = a!;
    m.cars[3].x = 500;
    m.pass(SOCIAL.every);
    assert.equal(m.last(1, 'friends')?.ask, true, `${a} ${b}`);
    m.cars[2].x = 900;
    m.pass(SOCIAL.every);
    assert.equal(m.last(1, 'friends')?.ask, false);
  }
});

test('friends are made only when both have asked, standing together', () => {
  const m = meeting();
  m.cars[3].x = 500;
  m.ask(1);
  assert.equal(m.last(2, 'friend')?.state, 'asked-you');
  assert.equal(m.last(1, 'friends')?.list.length ?? 0, 0);
  assert.equal(m.refused(1, { type: 'social', do: 'friend' }), 'already-asked');
  m.ask(2);
  assert.equal(m.last(1, 'friend')?.state, 'friends');
  assert.deepEqual(m.last(1, 'friends')?.list, [{ id: 2, x: 10, z: 0 }]);
  assert.deepEqual(m.last(2, 'friends')?.list, [{ id: 1, x: 5, z: 0 }]);
  assert.deepEqual(
    m.stored.map((c) => [c.player, c.friend]),
    [['p2', 'p1']],
  );
  assert.equal(m.refused(1, { type: 'social', do: 'friend' }), 'already-friends');
  assert.equal(m.refused(3, { type: 'social', do: 'friend' }), 'nobody-near');
  m.check();
});

test('only friends see where one is, and may stop it at any time', () => {
  const m = meeting();
  m.befriend();
  m.cars[2].x = 3000;
  m.pass(SOCIAL.every);
  assert.deepEqual(m.last(1, 'friends'), { type: 'friends', list: [{ id: 2, x: 3000, z: 0 }], ask: false });
  assert.equal(m.last(3, 'friends'), undefined);
  const before = m.sent[1].length;
  m.pass(SOCIAL.every);
  assert.equal(m.sent[1].length, before, 'nothing moved, nothing said');
  m.say(1, { type: 'social', do: 'unfriend', id: 2 });
  assert.deepEqual(m.last(1, 'friends')?.list, []);
  assert.deepEqual(m.last(2, 'friends')?.list, []);
  assert.equal(m.stored.at(-1)!.unfriend, 'p2');
  assert.equal(m.refused(1, { type: 'social', do: 'unfriend', id: 2 }), 'not-friends');
});

test('under 18 and adults do not become friends', () => {
  const m = meeting({ adults: [true, false, false] });
  m.cars[3].x = 500;
  // As if nobody stood there: the other's age group is nobody's business.
  assert.equal(m.refused(1, { type: 'social', do: 'friend' }), 'nobody-near');
  assert.equal(m.refused(2, { type: 'social', do: 'friend' }), 'nobody-near');
  m.pass(SOCIAL.every);
  assert.equal(m.last(1, 'friends'), undefined);
});

test('an age said anew between visits parts friends of different groups', () => {
  const m = meeting({ adults: [false, false, false] });
  m.befriend();
  m.play.leave(2);
  m.join(4, false, ['p1']); // another account, to show that stored friends of the other group stay unseen
  m.cars[4].x = 10;
  m.pass(SOCIAL.every);
  assert.deepEqual(m.last(1, 'friends')?.list, []);
  assert.equal(m.give(1, 1000, 4), 'no-friend-near');
});

test('a request left unanswered is forgotten, and an old one takes nobody by surprise', () => {
  const m = meeting();
  m.cars[3].x = 500;
  m.ask(1);
  m.pass(SOCIAL.askFor);
  m.ask(2);
  assert.equal(m.last(2, 'friend')?.state, 'asked', 'asks anew instead of accepting');
  assert.equal(m.last(1, 'friends')?.list.length ?? 0, 0);
});

test('a blocked friend gets no place in the very next message, both ways, and stays a friend on record', () => {
  const m = meeting();
  m.befriend();
  const places = (id: number) => m.last(id, 'friends')?.list.map((f) => f.id);
  m.blocks.add('p2>p1');
  m.pass(SOCIAL.every);
  assert.deepEqual([places(1), places(2)], [[], []]);
  assert.equal(m.give(1, 1000), 'no-friend-near');
  assert.equal(m.give(2, 1000), 'no-friend-near');
  // Nothing tells that there is a block: asking answers as if nobody stood there, and the other hears nothing.
  const heard = m.sent[1].length;
  assert.deepEqual(m.ask(2), [{ type: 'refused', code: 'nobody-near' }]);
  assert.equal(m.sent[1].length, heard);
  // The same word is said of those whose blocks cannot be read yet, so it must end nothing by itself.
  assert.ok(m.stored.every((c) => !c.unfriend));
  m.blocks.clear();
  m.pass(SOCIAL.every);
  assert.deepEqual([places(1), places(2)], [[2], [1]]);
});

test('a block between asking and answering makes no friendship', () => {
  const m = meeting();
  m.cars[3].x = 500;
  m.ask(1);
  m.blocks.add('p2>p1');
  assert.deepEqual(m.ask(2), [{ type: 'refused', code: 'nobody-near' }]);
  assert.equal(m.stored.length, 0);
});

test('a guest with a ticket is a visitor: the friendship ends with the visit and is never stored', () => {
  const m = meeting();
  m.play.leave(2);
  m.play.leave(3);
  // A ticket gives a guest a saved state, so only `visitor` says they are a guest.
  m.join(4, false, undefined, true);
  m.cars[4].x = 6;
  m.ask(1);
  m.ask(4);
  assert.deepEqual(
    m.last(1, 'friends')?.list.map((f) => f.id),
    [4],
  );
  assert.equal(m.stored.length, 0);
  m.play.leave(4);
  m.join(4, false, undefined, true);
  m.cars[4].x = 6;
  m.pass(SOCIAL.every);
  assert.deepEqual(m.last(1, 'friends')?.list, []);
  assert.deepEqual(m.ask(4), [{ type: 'friend', state: 'asked' }], 'asked anew, as strangers');
});

test('a friend near does not hide a stranger, and a gift goes to the one chosen', () => {
  const m = meeting();
  m.befriend();
  m.cars[3].x = 15;
  m.pass(SOCIAL.every);
  assert.equal(m.last(1, 'friends')?.ask, true);
  m.ask(1);
  m.ask(3);
  assert.equal(m.give(1, 1000, 3), undefined);
  assert.equal(m.balanceOf(3), 1_001_000);
  assert.equal(m.balanceOf(2), 1_000_000);
});

test('no gift between a guest and an account', () => {
  const m = meeting();
  m.play.leave(3);
  m.join(4, true);
  m.cars[4].x = 6;
  m.ask(1);
  m.ask(4);
  assert.equal(m.give(1, 1000, 4), 'gift-guest');
  assert.equal(m.give(4, 1000, 1), 'gift-guest');
});

test('a gift moves money from one wallet to the other: none appears, none is lost', () => {
  const m = meeting();
  m.befriend();
  assert.equal(m.give(1, 5000), undefined);
  assert.equal(m.balanceOf(1), 995_000);
  assert.equal(m.balanceOf(2), 1_005_000);
  const rows = m.stored.at(-1)!.rows;
  assert.deepEqual(
    rows.map((r) => [r.account, r.delta, r.reason]),
    [
      ['p1', -5000, 'gift'],
      ['p2', 5000, 'gift'],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, 2);
  m.check();
});

test('gifts are for friends near by, from a level, within a day of limits', () => {
  const stranger = meeting();
  assert.equal(stranger.give(1, 1000), 'no-friend-near');
  const young = meeting({ xp: 0 });
  young.befriend();
  assert.equal(young.give(1, 1000), 'level');
  const poor = meeting({ balance: 500 });
  poor.befriend();
  assert.equal(poor.give(1, 1000), 'not-enough');
  const m = meeting();
  m.befriend();
  for (let i = 0; i < SOCIAL.sentPerDay / SOCIAL.most; i++) {
    m.pass(1);
    assert.equal(m.give(1, SOCIAL.most), undefined);
  }
  m.pass(1);
  assert.equal(m.give(1, SOCIAL.least), 'gift-limit');
  assert.equal(m.balanceOf(2), 1_000_000 + SOCIAL.sentPerDay);
  m.pass(DAY);
  assert.equal(m.give(1, SOCIAL.least), undefined);
  m.cars[2].x = 100;
  assert.equal(m.give(1, SOCIAL.least), 'no-friend-near');
  assert.throws(() => playCommand.parse({ type: 'social', do: 'gift', id: 2, amount: SOCIAL.most + 1 }));
  assert.throws(() => playCommand.parse({ type: 'social', do: 'gift', id: 2, amount: -1000 }));
});

test('a day also limits what one player may receive', () => {
  const m = meeting({ balance: 10_000_000 });
  // 1, 3 and 4 are friends of 2.
  m.join(4);
  const pairs: [number, number][] = [
    [1, 2],
    [3, 2],
    [4, 2],
  ];
  for (const [a, b] of pairs) {
    for (const c of m.cars) if (c) c.x = 900 + Math.random();
    m.cars[a].x = 0;
    m.cars[b].x = 1;
    m.ask(a);
    m.ask(b);
  }
  const results = [1, 3, 4].map((from) => {
    for (const c of m.cars) if (c) c.x = 900;
    m.cars[from].x = 0;
    m.cars[2].x = 1;
    m.pass(1);
    m.give(from, SOCIAL.most, 2);
    m.pass(1);
    return m.give(from, SOCIAL.most, 2);
  });
  assert.deepEqual(results, [undefined, undefined, 'gift-limit']);
  assert.equal(m.balanceOf(2), 10_000_000 + SOCIAL.receivedPerDay);
});

test('stored friends are friends again; a guest is forgotten on leaving', () => {
  const m = meeting();
  m.play.leave(3);
  m.join(3, false, ['p1']);
  m.pass(SOCIAL.every);
  assert.deepEqual(
    m.last(1, 'friends')?.list.map((f) => f.id),
    [3],
  );
  m.play.leave(3);
  m.join(4, true);
  m.play.leave(2);
  m.cars[4].x = 6;
  m.ask(1);
  m.ask(4);
  assert.equal(m.stored.length, 0, 'a friendship with a guest is not stored');
  m.play.leave(4);
  m.join(4, true);
  m.pass(SOCIAL.every);
  assert.deepEqual(m.last(1, 'friends')?.list, []);
});

test('a job finished with a friend beside pays a little more', () => {
  const t = town();
  const friend = t.enter();
  t.play.command(1, { type: 'social', do: 'friend' }, t.at());
  t.play.command(friend.id, { type: 'social', do: 'friend' }, t.at());
  t.wait(5);
  t.command('ask');
  t.command('accept');
  t.drive(t.job().target);
  friend.car.x = t.job().target[0];
  friend.car.z = t.job().target[1];
  t.drive(t.job().target);
  const done = t.job();
  assert.equal(done.state, 'done');
  assert.equal(done.earned, Math.round(((done.fare + (done.tip ?? 0)) * (100 + SOCIAL.companyPercent)) / 100));
});

test('a job done alone pays the usual', () => {
  const t = town();
  ride(t);
  assert.equal(t.job().earned, t.job().fare + (t.job().tip ?? 0));
});
