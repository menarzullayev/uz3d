// The pass for the game server, from the account service. A guest account is made on the first visit and its
// session is kept in this browser.
const KEY = 'uz3d.session';
/** Kept while the account has a real sign-in: its session, once ended, is not replaced by a new guest. */
const SIGNED = 'uz3d.signed-in';

/**
 * `store` is asked every time: a browser may refuse storage, then the session lives as long as the page.
 * `locks` lets several windows take turns, so that they end up with one account and not one each.
 * The answer: a ticket; `undefined` when there is no account service to talk to now; `null` when the account is closed;
 * `false` when the session of a signed-in account has ended and the player has to sign in again.
 */
export function accounts(api: string, store: () => Storage, ask: typeof fetch = fetch, locks = navigator.locks) {
  // a function, not a generic arrow: the translation check reads this file as TSX
  function keep<T>(f: (s: Storage) => T) {
    try {
      return f(store());
    } catch {
      return undefined;
    }
  }
  /** For when storage is refused. */
  let mine: string | undefined;
  let signed = false;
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
        // read every time: another window may have made or renewed the account
        let token = keep((s) => s.getItem(KEY)) ?? mine;
        if (!token) {
          // a new guest here would look like the old account with its money and home gone; the memory counts too,
          // because storage may be refused or full
          if (keep((s) => s.getItem(SIGNED)) || signed) return false;
          const made = await post('/auth/guest');
          if (!made.ok) return undefined;
          const fresh = ((await made.json()) as { token: string }).token;
          keep((s) => s.setItem(KEY, fresh));
          token = fresh;
        }
        mine = token;
        const r = await post('/game/ticket', token);
        if (r.status === 403) return null; // no new account instead of a closed one
        if (r.status !== 401) {
          if (!r.ok) return undefined;
          const { ticket, guest } = (await r.json()) as { ticket: string; guest?: boolean };
          // a service that does not say must not turn a guest into somebody who cannot start again
          if (typeof guest === 'boolean') {
            signed = !guest;
            keep((s) => (guest ? s.removeItem(SIGNED) : s.setItem(SIGNED, '1')));
          }
          return ticket;
        }
        mine = undefined;
        // only the refused one: without locks another window may have saved a new one meanwhile
        if (keep((s) => s.getItem(KEY)) === token) keep((s) => s.removeItem(KEY));
      }
    } catch {
      // offline or too slow: the next connection tries again
    }
    return undefined;
  };
  // no locks outside a secure context (a page over plain http)
  return (): Promise<string | false | null | undefined> => (locks ? locks.request(KEY, pass) : pass());
}
