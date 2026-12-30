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

/** Keeps the session of the guest just made; undefined when the service made none. */
export async function keepGuest(made: Response, kept: Kept): Promise<string | undefined> {
  if (!made.ok) return undefined;
  const { token } = (await made.json()) as { token: string };
  kept.set(token);
  return token;
}

/** One window at a time changes the session. No locks outside a secure context (a page over plain http). */
export function locked<T>(locks: LockManager | undefined, work: () => Promise<T>): Promise<T> {
  return locks ? (locks.request(KEY, work) as Promise<T>) : work();
}

const FRIEND = 'uz3d.friend';
/**
 * A friend's link, `#d=<code>`: in the fragment, so that the code goes to no server and into no log. `tidy` gets the
 * address without it before anything else happens. `agree` asks the player, because whoever sent the link learns
 * which player they are. An agreed code is kept for this window until the account service has answered for it.
 */
export function friendLink(address: URL, store: () => Storage, tidy: (rest: string) => void, agree: () => boolean) {
  let code: string | undefined;
  const done = () => {
    code = undefined;
    try {
      store().removeItem(FRIEND);
    } catch {
      // storage is refused: the page's memory is all there is
    }
  };
  const fragment = new URLSearchParams(address.hash.slice(1));
  const given = fragment.get('d');
  if (given === null) {
    try {
      code = store().getItem(FRIEND) ?? undefined;
    } catch {
      // as above
    }
  } else {
    fragment.delete('d');
    address.hash = String(fragment);
    tidy(address.pathname + address.search + address.hash);
    done();
    if (/^[A-Za-z0-9_-]{16,32}$/.test(given) && agree()) {
      code = given;
      try {
        store().setItem(FRIEND, given);
      } catch {
        // as above
      }
    }
  }
  return { code: () => code, done };
}

/**
 * Locks let several windows take turns, so that they end up with one account and not one each.
 * The answer: a ticket; `undefined` when there is no account service to talk to now; `null` when the account is closed;
 * `false` when the session of a signed-in account has ended and the player has to sign in again.
 */
export function accounts(
  api: string,
  kept: Kept,
  ask: typeof fetch = fetch,
  locks = navigator.locks,
  link?: ReturnType<typeof friendLink>,
) {
  const post = (path: string, bearer?: string, body?: object) =>
    ask(api + path, {
      method: 'POST',
      headers: {
        ...(bearer && { authorization: `Bearer ${bearer}` }),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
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
          token = await keepGuest(await post('/auth/guest'), kept);
          if (!token) return undefined;
        }
        const friend = link?.code();
        const r = await post('/game/ticket', token, friend ? { friend } : undefined);
        if (r.status === 403) {
          link?.done(); // it must not wait for whoever uses this window next
          return null; // no new account instead of a closed one
        }
        if (r.status !== 401) {
          if (!r.ok) return undefined;
          const said = (await r.json()) as { ticket: string; guest?: boolean; friend?: 'near' | 'gone' | 'age' };
          const { ticket, guest } = said;
          // `age`: asked again once the date of birth is said
          if (said.friend && said.friend !== 'age') link?.done();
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
