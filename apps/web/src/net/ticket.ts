// The pass for the game server, from the account service. A guest account is made on the first visit and its
// session is kept in this browser.
export const KEY = 'uz3d.session';
/** Kept while the account has a real sign-in: its session, once ended, is not replaced by a new guest. */
const SIGNED = 'uz3d.signed-in';

/**
 * The session of this browser. `store` is asked every time, because another window may have written meanwhile. The
 * memory of the page stands in when storage is refused or full.
 */
export function keptSession(store: () => Storage) {
  // a function, not a generic arrow: the translation check reads this file as TSX
  function keep<T>(f: (s: Storage) => T) {
    try {
      return f(store());
    } catch {
      return undefined;
    }
  }
  let mine: string | undefined;
  let signed = false;
  /** Storage refused the last write, so an empty storage does not mean that there is no session. */
  let unsaved = false;
  return {
    get(): string | undefined {
      const stored = keep((s) => s.getItem(KEY));
      // another window has signed out: what this page remembers is over too
      if (stored || (stored === null && !unsaved)) mine = stored ?? undefined;
      return mine;
    },
    set(token: string) {
      mine = token;
      unsaved = !keep((s) => {
        s.setItem(KEY, token);
        return true;
      });
      // the one before must not come back
      if (unsaved) keep((s) => s.removeItem(KEY));
    },
    /** Only the named one: without locks another window may have saved a new one meanwhile. */
    drop(token: string) {
      mine = undefined;
      if (keep((s) => s.getItem(KEY)) === token) keep((s) => s.removeItem(KEY));
    },
    signed: () => !!keep((s) => s.getItem(SIGNED)) || signed,
    mark(real: boolean) {
      signed = real;
      keep((s) => (real ? s.setItem(SIGNED, '1') : s.removeItem(SIGNED)));
    },
  };
}
export type Kept = ReturnType<typeof keptSession>;

/** One window at a time changes the session. No locks outside a secure context (a page over plain http). */
export function locked<T>(locks: LockManager | undefined, work: () => Promise<T>): Promise<T> {
  return locks ? (locks.request(KEY, work) as Promise<T>) : work();
}

/**
 * Locks let several windows take turns, so that they end up with one account and not one each.
 * The answer: a ticket; `undefined` when there is no account service to talk to now; `null` when the account is closed;
 * `false` when the session of a signed-in account has ended and the player has to sign in again.
 */
export function accounts(api: string, kept: Kept, ask: typeof fetch = fetch, locks = navigator.locks) {
  const post = (path: string, bearer?: string) =>
    ask(api + path, {
      method: 'POST',
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      signal: AbortSignal.timeout(5000),
    });

  const pass = async (): Promise<string | false | null | undefined> => {
    try {
      // the second round is for a session that has ended: then a new guest is made
      for (let round = 0; round < 2; round++) {
        let token = kept.get();
        if (!token) {
          // a new guest here would look like the old account with its money and home gone
          if (kept.signed()) return false;
          const made = await post('/auth/guest');
          if (!made.ok) return undefined;
          token = ((await made.json()) as { token: string }).token;
          kept.set(token);
        }
        const r = await post('/game/ticket', token);
        if (r.status === 403) return null; // no new account instead of a closed one
        if (r.status !== 401) {
          if (!r.ok) return undefined;
          const { ticket, guest } = (await r.json()) as { ticket: string; guest?: boolean };
          // a service that does not say must not turn a guest into somebody who cannot start again
          if (typeof guest === 'boolean') kept.mark(!guest);
          return ticket;
        }
        kept.drop(token);
      }
    } catch {
      // offline or too slow: the next connection tries again
    }
    return undefined;
  };
  return () => locked(locks, pass);
}
