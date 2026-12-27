// The pass for the game server, from the account service. A guest account is made on the first visit and its
// session is kept in this browser.
const KEY = 'uz3d.session';

/**
 * `store` is asked every time: a browser may refuse storage, then the session lives as long as the page.
 * `locks` lets several windows take turns, so that they end up with one account and not one each.
 * The answer: a ticket; `undefined` when there is no account service to talk to now; `null` when the account is closed.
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
  const post = (path: string, bearer?: string) =>
    ask(api + path, {
      method: 'POST',
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      signal: AbortSignal.timeout(5000),
    });

  const pass = async (): Promise<string | null | undefined> => {
    try {
      // the second round is for a session that has ended: then a new guest is made
      for (let round = 0; round < 2; round++) {
        // read every time: another window may have made or renewed the account
        let token = keep((s) => s.getItem(KEY)) ?? mine;
        if (!token) {
          const made = await post('/auth/guest');
          if (!made.ok) return undefined;
          const fresh = ((await made.json()) as { token: string }).token;
          keep((s) => s.setItem(KEY, fresh));
          token = fresh;
        }
        mine = token;
        const r = await post('/game/ticket', token);
        if (r.status === 403) return null; // no new account instead of a closed one
        if (r.status !== 401) return r.ok ? ((await r.json()) as { ticket: string }).ticket : undefined;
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
  return (): Promise<string | null | undefined> => (locks ? locks.request(KEY, pass) : pass());
}
