// The pass for the game server, from the account service. A guest account is made on the first visit and its
// session is kept in this browser.
const KEY = 'uz3d.session';

/**
 * `store` is asked every time: a browser may refuse storage, then the session lives as long as the page.
 * The answer: a ticket; `undefined` when there is no account service to talk to now; `null` when the account is closed.
 */
export function accounts(api: string, store: () => Storage, ask: typeof fetch = fetch) {
  // a function, not a generic arrow: the translation check reads this file as TSX
  function keep<T>(f: (s: Storage) => T) {
    try {
      return f(store());
    } catch {
      return undefined;
    }
  }
  let token = keep((s) => s.getItem(KEY)) ?? undefined;
  const post = (path: string, bearer?: string) =>
    ask(api + path, {
      method: 'POST',
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      signal: AbortSignal.timeout(5000),
    });

  return async (): Promise<string | null | undefined> => {
    try {
      // the second round is for a session that has ended: then a new guest is made
      for (let round = 0; round < 2; round++) {
        if (!token) {
          const made = await post('/auth/guest');
          if (!made.ok) return undefined;
          token = ((await made.json()) as { token: string }).token;
          keep((s) => s.setItem(KEY, token!));
        }
        const r = await post('/game/ticket', token);
        if (r.status === 403) return null; // no new account instead of a closed one
        if (r.status !== 401) return r.ok ? ((await r.json()) as { ticket: string }).ticket : undefined;
        token = undefined;
        keep((s) => s.removeItem(KEY));
      }
    } catch {
      // offline or too slow: the next connection tries again
    }
    return undefined;
  };
}
