// What the phone knows: the server says these as they happen, long before the phone is opened.
import type { PlayEvent } from '@uz3d/core/rules/messages';

type Of<T> = Extract<PlayEvent, { type: T }>;
export interface Phone {
  balance?: number;
  level?: number;
  /** The newest first, and only those heard since `me`: the server keeps no list to ask for. */
  moves: { n: number; delta: number; reason: Of<'money'>['reason'] }[];
  friends: Of<'friends'>['list'];
  /** Somebody close enough may be asked to be a friend. */
  ask: boolean;
  /** The job on offer or under way. */
  job?: Of<'job'>;
}

export const MOVES = 10;
const EMPTY: Phone = { moves: [], friends: [], ask: false };

function after(phone: Phone, e: PlayEvent): Phone {
  switch (e.type) {
    case 'me':
      // a fresh start, perhaps of another account: nothing of before may be shown
      return { ...EMPTY, balance: e.balance, level: e.level };
    case 'level':
      return { ...phone, level: e.level };
    case 'money': {
      const move = { n: (phone.moves[0]?.n ?? 0) + 1, delta: e.delta, reason: e.reason };
      return { ...phone, balance: e.balance, moves: [move, ...phone.moves].slice(0, MOVES) };
    }
    case 'friends':
      return { ...phone, friends: e.list, ask: e.ask };
    case 'job': {
      const live = e.state === 'offered' || e.state === 'accepted' || e.state === 'picked_up';
      return { ...phone, job: live ? e : undefined };
    }
    case 'refused':
      return e.code === 'no-job' || e.code === 'no-offer' ? { ...phone, job: undefined } : phone;
    default:
      return phone;
  }
}

export function phoneStore() {
  let phone = EMPTY;
  const listeners = new Set<() => void>();
  return {
    get: () => phone,
    listen(told: () => void) {
      listeners.add(told);
      return () => void listeners.delete(told);
    },
    hear(events: readonly PlayEvent[]) {
      const next = events.reduce(after, phone);
      if (next === phone) return;
      phone = next;
      for (const told of listeners) told();
    },
  };
}
export type PhoneStore = ReturnType<typeof phoneStore>;
