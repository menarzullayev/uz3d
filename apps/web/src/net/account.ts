// The player's account, for the menus: who I am, my age, signing in with Google or Telegram, signing out.
// Nothing here has words for the screen; the menus have them.
import { type Kept, keepGuest, locked } from './ticket.ts';

export interface Me {
  code: string;
  name: string;
  /** `guest` until there is a real sign-in. */
  state: string;
  age: 'teen' | 'adult';
  /** False until the date of birth has been given. */
  declared: boolean;
}
/**
 * other-account: that sign-in has an account of its own (to use it: sign in with it again, with no `me()` in between,
 * which forgets the warning; this session is left, and a guest's progress with it). already-linked: this
 * account has another sign-in of that provider. stale: sign in again before adding one. age-given: it is given once.
 * switched: another window changed the account since `me()`; show it again and ask again.
 */
export type Why =
  'other-account' | 'already-linked' | 'stale' | 'closed' | 'age-given' | 'switched' | 'invalid' | 'failed';
/** restored: this sign-in has called off a removal that had been asked for. */
export type Result = { ok: true; me: Me; restored?: boolean } | { ok: false; why: Why };
export type Provider = 'google' | 'telegram';
export interface Account {
  /** Those the build was given a client id for: the others have no button. */
  readonly providers: readonly Provider[];
  /** Undefined: nobody is signed in here, not even as a guest, or the service is away. */
  me(): Promise<Me | undefined>;
  /**
   * `birthDate` is YYYY-MM-DD and is accepted once. Whoever has no session yet becomes a guest by it: the first scene asks
   * before the game line, which makes guests otherwise, is opened. 'failed' with no `me()` before it: the service is away.
   */
  declareAge(birthDate: string): Promise<Result>;
  /**
   * A guest who signs out cannot come back to that account: the menu asks first. unreached: forgotten here, but the
   * service could not be told, so the session lives on there. switched: nothing was done, as for `Why`.
   */
  logout(): Promise<'out' | 'unreached' | 'switched'>;
  /** Puts Google's own button into `parent`; `done` hears how it went after the player has used it. */
  google(parent: HTMLElement, done: (r: Result) => void): Promise<void>;
  /** Gets ready and returns what the menu's button calls. It must be called straight from the click. */
  telegram(done: (r: Result) => void): Promise<() => void>;
  /**
   * Any other call of the service as the player the menu shows: reports, blocks, sanctions, sign-ins, export, removal
   * (apps/api/README.md). `data` is the JSON answer, its `message` on a refusal. status 401: nobody is signed in any
   * more. Ask `me` first: otherwise 'switched'. After a call that ends the session (removal, logout-all) call
   * `logout`. Encode codes put into `path`; signing in does not go through here.
   */
  request(
    method: 'GET' | 'POST' | 'DELETE',
    path: `/${string}`,
    body?: unknown,
  ): Promise<{ status: number; data: unknown } | 'switched' | 'unreached'>;
}

interface Google {
  initialize(o: { client_id: string; nonce: string; callback(r: { credential: string }): void }): void;
  renderButton(parent: HTMLElement, o: Record<string, string>): void;
}
interface Telegram {
  auth(o: { client_id: number; nonce: string }, f: (r: { id_token?: string }) => void): void;
}
const SCRIPTS = {
  google: 'https://accounts.google.com/gsi/client',
  telegram: 'https://oauth.telegram.org/js/telegram-login.js?6',
};
type Load = (provider: Provider) => Promise<unknown>;

/** The provider's own library, fetched only when somebody wants to sign in with it. */
const fromPage: Load = (provider) =>
  new Promise((ok, no) => {
    const page = window as unknown as { google?: { accounts: { id: Google } }; Telegram?: { Login: Telegram } };
    const library = () => (provider === 'google' ? page.google?.accounts.id : page.Telegram?.Login);
    if (library()) return ok(library());
    const script = document.createElement('script');
    script.src = SCRIPTS[provider];
    const fail = () => {
      clearTimeout(late);
      script.remove();
      no(new Error(`cannot load the ${provider} sign-in`));
    };
    const late = setTimeout(fail, 15_000);
    script.onload = () => {
      clearTimeout(late);
      if (library()) ok(library());
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });

const base64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
/** Who the provider says it is, only to tell one sign-in from another: the service checks the token. */
function subject(idToken: string): string {
  try {
    const claims = idToken.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    return String(JSON.parse(atob(claims)).sub);
  } catch {
    return idToken;
  }
}
/** The provider signs the hash of a secret only this page knows: its token is useless to whoever else sees it. */
async function secret() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const nonce = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, nonce };
}

export function account(o: {
  api: string;
  kept: Kept;
  ids: { google?: string; telegram?: string };
  /** The account is another one, or says something else of itself: the game line starts again. */
  changed(): void;
  /** The window is now another account's, or nobody's: what it kept for whoever used it before is forgotten. */
  forget?(): void;
  load?: Load;
  ask?: typeof fetch;
  locks?: LockManager;
}): Account {
  const { api, kept, ids, changed, load = fromPage, ask = fetch, locks = navigator.locks } = o;
  const call = (path: string, token?: string, body?: unknown, method = 'POST', wait = 8000) =>
    ask(api + path, {
      method,
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(wait),
    });
  /** The session the menu last showed: what it then does must land on that account and no other. */
  let shown: string | undefined;
  const switched = () => {
    const now = kept.get();
    // with no session at all there is no other account to hit: signing in is what helps then
    const moved = shown !== undefined && now !== undefined && now !== shown;
    if (moved) shown = undefined;
    return moved;
  };
  const refused = async (r: Response, conflict: Why): Promise<Result> => {
    const { message } = (await r.json().catch(() => ({}))) as { message?: string };
    let why: Why = 'failed';
    if (r.status === 400) why = 'invalid';
    if (r.status === 403) why = message === 'sign in again first' ? 'stale' : 'closed';
    if (r.status === 409) why = message === 'this sign-in belongs to another account' ? 'other-account' : conflict;
    return { ok: false, why };
  };

  /** The sign-in just refused as another account's, and to whom: the same again from there means "go there". */
  let other: { who: string; session: string | undefined } | undefined;
  const signIn = (provider: Provider, idToken: string, verifier: string) =>
    locked(locks, async (): Promise<Result> => {
      if (switched()) return { ok: false, why: 'switched' };
      try {
        const old = kept.get();
        const who = `${provider} ${subject(idToken)}`;
        // signing out first would not get there: the game makes a new guest at once
        // only from the session that was told so: another one has not been warned
        const token = other?.who === who && other.session === old ? undefined : old;
        const route = `/auth/login/${provider}`;
        const was = kept.signed();
        // if the answer is lost, the guest session may be gone already: then no new guest, but signing in again
        if (token) kept.mark(true);
        // with a session the sign-in is added to this account, so a guest keeps what they have
        let adding = token !== undefined;
        let r = await call(route, token, { idToken, verifier });
        // a session that has ended must not stand in the way of signing in
        if (r.status === 401 && token) {
          adding = false;
          r = await call(route, undefined, { idToken, verifier });
        }
        if (!r.ok) {
          kept.mark(was);
          const no = await refused(r, 'already-linked');
          other = !no.ok && no.why === 'other-account' ? { who, session: old } : undefined;
          return no;
        }
        const made = (await r.json()) as { token: string; account: Me; restored?: boolean };
        kept.set(made.token);
        kept.mark(true);
        other = undefined;
        // the session left behind is ended, not only forgotten
        if (old && !token) await call('/auth/logout', old).catch(() => {});
        shown = made.token;
        // added to the account that was here, it is still the same player: a friend's link agreed to waits on
        if (!adding) o.forget?.();
        changed();
        return { ok: true, me: made.account, ...(made.restored && { restored: true }) };
      } catch {
        return { ok: false, why: 'failed' };
      }
    });

  const need = (provider: Provider) => {
    const id = ids[provider];
    if (!id) throw new Error(`${provider} sign-in is off: no client id`);
    return id;
  };

  return {
    providers: (['google', 'telegram'] as const).filter((p) => ids[p]),
    async me() {
      const token = kept.get();
      shown = token;
      // asked anew: a warning given before this is not taken for consent hours later, at the price of a guest's progress
      other = undefined;
      if (!token) return undefined;
      try {
        const r = await call('/me', token, undefined, 'GET');
        // ended elsewhere: the game line finds out now, and then there is a way back to offer
        if (r.status === 401 && kept.get() === token) changed();
        return r.ok ? ((await r.json()) as Me) : undefined;
      } catch {
        return undefined;
      }
    },
    declareAge: (birthDate) =>
      locked(locks, async (): Promise<Result> => {
        if (switched()) return { ok: false, why: 'switched' };
        try {
          // not in place of a real account whose session has ended: that one is to sign in again
          const guest = kept.get() || kept.signed() ? undefined : await keepGuest(await call('/auth/guest'), kept);
          const r = await call('/me/age', guest ?? kept.get(), { birthDate });
          if (!r.ok) {
            // given already, perhaps by a call whose answer was lost: the line starts again with the age that is kept
            if (r.status === 409) changed();
            return await refused(r, 'age-given');
          }
          const me = (await r.json()) as Me;
          changed();
          return { ok: true, me };
        } catch {
          return { ok: false, why: 'failed' };
        }
      }),
    logout: () =>
      locked(locks, async () => {
        if (switched()) return 'switched';
        const token = kept.get();
        let told = true;
        if (token) {
          // forgotten here even if the service cannot be told; 401: it had ended already
          told = await call('/auth/logout', token).then(
            (r) => r.ok || r.status === 401,
            () => false,
          );
          kept.drop(token);
        }
        kept.mark(false);
        shown = undefined;
        o.forget?.();
        changed();
        return told ? 'out' : 'unreached';
      }),
    request: (method, path, body) => {
      // The export only reads and may take minutes on a slow line: it holds up no other call, and has longer.
      const long = path === '/me/export';
      const work = async () => {
        if (switched()) return 'switched';
        const token = kept.get();
        if (!token) return { status: 401, data: undefined };
        // only on the account `me` last gave: asked again after 'switched', it still is not that one
        if (token !== shown) return 'switched';
        try {
          const r = await call(path, token, body, method, long ? 120_000 : undefined);
          const data = await r.json().catch(() => undefined);
          // without the lock the account may have changed meanwhile: one player's export is not the next one's
          if (long && kept.get() !== token) return 'switched';
          return { status: r.status, data };
        } catch {
          return 'unreached';
        }
      };
      return long ? work() : locked(locks, work);
    },
    async google(parent, done) {
      const id = need('google');
      const library = (await load('google')) as Google;
      const { verifier, nonce } = await secret();
      library.initialize({
        client_id: id,
        nonce,
        callback: (r) => void signIn('google', r.credential, verifier).then(done),
      });
      library.renderButton(parent, { type: 'standard', theme: 'filled_blue', size: 'large' });
    },
    async telegram(done) {
      const id = Number(need('telegram'));
      const library = (await load('telegram')) as Telegram;
      // made before the click: a popup opened after waiting is blocked
      const { verifier, nonce } = await secret();
      return () =>
        library.auth({ client_id: id, nonce }, (r) => {
          if (!r.id_token) return done({ ok: false, why: 'failed' });
          void signIn('telegram', r.id_token, verifier).then(done);
        });
    },
  };
}
