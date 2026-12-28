/**
 * Players who meet: two who stand together and both ask become friends and see each other on the way; friends beside
 * each other may give game money, within a day's limits; a job finished with a friend near pays a little more.
 * Under 18 and adults do not mix, and a block hides two people from each other. Mirrors social.friendship and
 * social.gift; money moves between the two wallets only.
 */
import { type Book, type Row, transfer } from './ledger.ts';
import { levelOf, type Progress } from './level.ts';
import type { PlayCommand, PlayEvent } from './messages.ts';

export const SOCIAL = {
  /** Metres: how near to ask or to give, and how near a friend counts as working with you. */
  near: 20,
  company: 50,
  /** Of a job's pay, added when a friend is near at its end. */
  companyPercent: 10,
  /** A gift, and what one player may send and receive in a day. */
  least: 1000,
  most: 50_000,
  sentPerDay: 100_000,
  receivedPerDay: 200_000,
  /** Only from this level, so that fresh accounts are of no use for carrying money. */
  giftLevel: 3,
  friends: 100,
  /** An unanswered request is forgotten after this, ms. */
  askFor: 60_000,
  /** Requests of one person to another in a day, answered or not. */
  asks: 3,
  /** How often the whereabouts of friends are told, ms. */
  every: 2000,
} as const;

interface Member {
  player: string;
  car: { x: number; z: number };
  progress: Progress;
  adult: boolean;
  /** Has not said their age yet: nobody's friend and nobody to ask. */
  undeclared: boolean;
  /** Nothing of theirs is kept, so no money crosses between them and an account. */
  guest: boolean;
  /** A guest, with a ticket or without: a friendship with them lasts the visit, or a friend could follow them for days. */
  visitor: boolean;
}
type Command = Extract<PlayCommand, { type: 'social' }>;
interface Change {
  player: string;
  rows: Row[];
  /** A friendship with this player began or ended (social.friendship). */
  friend?: string;
  unfriend?: string;
}

const apart = (a: Member, b: Member) => Math.hypot(a.car.x - b.car.x, a.car.z - b.car.z);
const DAY = 86_400_000;

export function createSocial(
  book: Book,
  members: ReadonlyMap<number, Member>,
  o: {
    send(id: number, events: PlayEvent[]): void;
    store?(change: Change): void;
    /** Whether either has blocked the other. True too while that cannot be said: hide by it, end nothing by it. */
    blocked?(a: string, b: string): boolean;
    /** A block that has been read and ends a friendship: only this unties one. */
    cut?(a: string, b: string): boolean;
  },
) {
  const friends = new Map<string, Set<string>>();
  /** Who has asked whom and waits, as `from>to`, with when. */
  const asked = new Map<string, number>();
  // shortcut: a day's requests and gifts are counted in memory, so a restart opens the limits again; store them.
  const askedToday = new Map<string, number>();
  const sent = new Map<string, number>();
  const received = new Map<string, number>();
  let day = 0;
  /** What each was last told, so that nothing is repeated. */
  const told = new Map<number, string>();
  let next = 0;

  /** A day is Tashkent's, as for experience. */
  const newDay = (now: number) => {
    const today = Math.floor((now + 5 * 3_600_000) / DAY);
    if (today === day) return;
    day = today;
    askedToday.clear();
    sent.clear();
    received.clear();
  };

  const tied = (a: Member, b: Member) => friends.get(a.player)?.has(b.player) ?? false;
  /** Not to be shown to each other. Asked every time: a block may be made in the middle of a visit. */
  const blocked = (a: Member, b: Member) => o.blocked?.(a.player, b.player) ?? false;
  /** Of one age group, both having said which. */
  const peers = (a: Member, b: Member) => a.adult === b.adult && !a.undeclared && !b.undeclared;
  /** Friends who may act as such now: the age group is checked every time, it can be said anew between visits. */
  const are = (a: Member, b: Member) => {
    if (!tied(a, b) || !peers(a, b)) return false;
    if (!blocked(a, b)) return true;
    // A block that ends a friendship has ended it in the store too, so it is forgotten here or lifting the block would
    // bring it back. `blocked` alone is said also while nothing can be read: that only hides.
    if (o.cut?.(a.player, b.player)) untie(a.player, b.player);
    return false;
  };
  const waiting = (from: Member, to: Member, now: number) =>
    now - (asked.get(`${from.player}>${to.player}`) ?? Number.NEGATIVE_INFINITY) < SOCIAL.askFor;
  /**
   * Somebody one could ask, as far as `me` can tell. Everybody who is not a friend passes, whether a request can reach
   * them or not: what is offered and answered must say nothing about who stands there.
   */
  const stranger = (me: Member) => (other: Member) => !me.undeclared && !are(me, other);
  /** Whether a request from one can reach the other. */
  const reaches = (a: Member, b: Member) => peers(a, b) && !blocked(a, b);
  const tie = (a: string, b: string) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      const set = friends.get(x);
      if (set) set.add(y);
      else friends.set(x, new Set([y]));
    }
  };
  const untie = (a: string, b: string) => {
    friends.get(a)?.delete(b);
    friends.get(b)?.delete(a);
  };

  /** The nearest other player within `near` metres that passes. */
  const nearest = (me: Member, passes: (other: Member) => boolean): [number, Member] | undefined => {
    let best: [number, Member] | undefined;
    let far: number = SOCIAL.near;
    for (const [id, other] of members) {
      if (other === me || apart(me, other) > far || !passes(other)) continue;
      far = apart(me, other);
      best = [id, other];
    }
    return best;
  };

  const cell = (v: number) => Math.floor(v / SOCIAL.near);
  /**
   * The members by player and by square, made once for a pass over all of them: comparing every one with every other
   * is too slow with hundreds.
   */
  const indexed = () => {
    const ids = new Map<string, number>();
    const cells = new Map<string, Member[]>();
    for (const [id, m] of members) {
      ids.set(m.player, id);
      const key = `${cell(m.car.x)}:${cell(m.car.z)}`;
      const list = cells.get(key);
      if (list) list.push(m);
      else cells.set(key, [m]);
    }
    return { ids, cells };
  };
  /** Somebody stands near enough to ask: in this square or one beside it. */
  const askable = (me: Member, cells: Map<string, Member[]>) => {
    const passes = stranger(me);
    for (let i = cell(me.car.x) - 1; i <= cell(me.car.x) + 1; i++) {
      for (let j = cell(me.car.z) - 1; j <= cell(me.car.z) + 1; j++) {
        for (const other of cells.get(`${i}:${j}`) ?? []) {
          if (other !== me && apart(me, other) <= SOCIAL.near && passes(other)) return true;
        }
      }
    }
    return false;
  };

  /** Friends online, and whether somebody stands near enough to ask. */
  const whereabouts = (me: Member, { ids, cells } = indexed()) => {
    const list: { id: number; x: number; z: number }[] = [];
    for (const player of friends.get(me.player) ?? []) {
      const id = ids.get(player);
      const other = id === undefined ? undefined : members.get(id);
      if (other && are(me, other)) list.push({ id: id!, x: Math.round(other.car.x), z: Math.round(other.car.z) });
    }
    return { type: 'friends' as const, list, ask: askable(me, cells) };
  };
  const tell = (id: number, me: Member, always = false, index?: ReturnType<typeof indexed>) => {
    const event = whereabouts(me, index);
    const said = JSON.stringify(event);
    const before = told.get(id);
    if (!always && said === (before ?? JSON.stringify({ type: 'friends', list: [], ask: false }))) return;
    told.set(id, said);
    o.send(id, [event]);
  };

  const ask = (id: number, me: Member, now: number): string | undefined => {
    // Somebody who has just asked is answered first, even when another stranger stands nearer; otherwise the nearest
    // is asked, reachable or not: passing one over for a farther one would show which kind they are.
    const found =
      nearest(me, (other) => stranger(me)(other) && waiting(other, me, now) && reaches(me, other)) ??
      nearest(me, stranger(me));
    if (!found) return nearest(me, (other) => are(me, other)) ? 'already-friends' : 'nobody-near';
    const [there, other] = found;
    if ([me, other].some((m) => (friends.get(m.player)?.size ?? 0) >= SOCIAL.friends)) return 'too-many';
    const silent = !reaches(me, other);
    if (silent || !waiting(other, me, now)) {
      const key = `${me.player}>${other.player}`;
      newDay(now);
      const times = askedToday.get(key) ?? 0;
      if (waiting(me, other, now) || times >= SOCIAL.asks) return 'already-asked';
      asked.set(key, now);
      askedToday.set(key, times + 1);
      o.send(id, [{ type: 'friend', state: 'asked' }]);
      // Answered like any other, and one the request cannot reach hears nothing of it.
      if (!silent) o.send(there, [{ type: 'friend', state: 'asked-you', from: id }]);
      return;
    }
    asked.delete(`${other.player}>${me.player}`);
    tie(me.player, other.player);
    // Kept only between two who stay: a visitor is gone for good when they leave.
    if (!me.visitor && !other.visitor) o.store?.({ player: me.player, rows: [], friend: other.player });
    for (const [to, member] of [
      [id, me],
      [there, other],
    ] as const) {
      o.send(to, [{ type: 'friend', state: 'friends' }]);
      tell(to, member, true);
    }
  };

  const gift = (id: number, me: Member, there: number, amount: number, now: number): string | undefined => {
    const other = members.get(there);
    if (!other || !are(me, other) || apart(me, other) > SOCIAL.near) return 'no-friend-near';
    // No money between a guest and an account: a ticket's wallet is kept, and throw-away guests would feed one account.
    // Without a ticket it is not kept, and money moved there would be made or lost in the database.
    if (me.visitor !== other.visitor || me.guest !== other.guest) return 'gift-guest';
    if (levelOf(me.progress.xp) < SOCIAL.giftLevel) return 'level';
    newDay(now);
    const given = sent.get(me.player) ?? 0;
    const got = received.get(other.player) ?? 0;
    if (given + amount > SOCIAL.sentPerDay || got + amount > SOCIAL.receivedPerDay) return 'gift-limit';
    const posted = transfer(book, `gift:${me.player}:${other.player}:${now}`, 'gift', me.player, other.player, amount);
    if (!posted.ok) return posted.why === 'duplicate' ? 'too-soon' : posted.why;
    sent.set(me.player, given + amount);
    received.set(other.player, got + amount);
    o.store?.({ player: me.player, rows: posted.rows });
    for (const r of posted.rows) {
      const to = r.account === me.player ? id : there;
      o.send(to, [{ type: 'money', delta: r.delta, balance: r.balance, reason: r.reason }]);
    }
  };

  return {
    has: (player: string) => !!friends.get(player)?.size,
    /** Where an online friend is, as the friends list says it; nothing for anybody else. */
    where: (me: Member, id: number) => whereabouts(me).list.find((f) => f.id === id),
    /** Friends as they were stored: what the store says replaces what was held. */
    join(player: string, saved?: readonly string[]) {
      if (!saved) return;
      for (const other of [...(friends.get(player) ?? [])]) untie(player, other);
      for (const other of saved) tie(player, other);
    },
    command(id: number, cmd: Command, now: number) {
      const me = members.get(id);
      if (!me) return;
      let why: string | undefined;
      if (cmd.do === 'friend') why = ask(id, me, now);
      else if (cmd.do === 'gift') why = gift(id, me, cmd.id, cmd.amount, now);
      else {
        const other = members.get(cmd.id);
        // Only one who is shown as a friend: any other answer would tell why they are not.
        if (!other || !are(me, other)) why = 'not-friends';
        else {
          untie(me.player, other.player);
          if (!me.visitor && !other.visitor) o.store?.({ player: me.player, rows: [], unfriend: other.player });
          tell(id, me, true);
          tell(cmd.id, other, true);
        }
      }
      if (why) o.send(id, [{ type: 'refused', code: why }]);
    },
    /** A friend of this member is near enough to count as working with them. */
    company: (me: Member) =>
      [...members.values()].some((other) => are(me, other) && apart(me, other) <= SOCIAL.company),
    /** Said again to a client that has (re)connected. */
    hello(id: number) {
      const me = members.get(id);
      told.delete(id);
      if (me) tell(id, me);
    },
    tick(now: number) {
      if (now < next) return;
      next = now + SOCIAL.every;
      for (const [key, at] of asked) if (now - at >= SOCIAL.askFor) asked.delete(key);
      const index = indexed();
      for (const [id, me] of members) tell(id, me, false, index);
    },
    /** Called while the member is still in the map. */
    leave(id: number) {
      const me = members.get(id);
      told.delete(id);
      if (!me) return;
      if (!me.visitor) return;
      for (const other of [...(friends.get(me.player) ?? [])]) untie(me.player, other);
      friends.delete(me.player);
    },
  };
}
