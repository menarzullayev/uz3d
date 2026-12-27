// What the panel asks of the account service (apps/api/README.md, «Şikoyat, blok, jazo»), as the moderator whose
// session this browser keeps. The service alone decides who may see or do anything.
import { isKey } from '@uz3d/i18n';
import { KEY } from '../../web/src/net/ticket.ts';

export const KINDS = ['warning', 'text_mute', 'voice_mute', 'trade_lock', 'suspension', 'permanent_ban'] as const;
export type Kind = (typeof KINDS)[number];
/** The sanctions that end by themselves: they need a length, the others must have none. */
export const TIMED: readonly Kind[] = ['text_mute', 'voice_mute', 'trade_lock', 'suspension'];
/** Lengths offered, hours. */
export const LENGTHS = [1, 24, 72, 168, 720];

export type Category =
  'child_safety' | 'threat' | 'sexual' | 'hate' | 'privacy' | 'fraud' | 'cheating' | 'insult' | 'spam' | 'other';
export type Subject = 'message' | 'voice' | 'name' | 'avatar' | 'behaviour' | 'cheating' | 'other';

/** How many cases the service sends at once. */
export const PER_PAGE = 100;

/** A row of the queue or of the decided cases. */
export interface Case {
  id: string;
  priority: 1 | 2 | 3;
  due: string;
  player: string;
  name: string;
  /** A count, which the service sends as a string. */
  reports: string;
  /** Decided cases only: when it was decided or, if appealed, when the appeal was settled. */
  at?: string;
}
/** A page of cases, with how many there are in all and the open one no moderator has opened that waits longest. */
export interface Listed {
  cases: Case[];
  /** Absent from an older service, which says nothing about the whole list. */
  total?: number;
  oldest?: { category: Category; since: string };
}
/** What the service says about the whole list, in the headers of its answer. */
export function whole(h: Headers | undefined): Omit<Listed, 'cases'> {
  const total = Number(h?.get('x-total-count') ?? Number.NaN);
  const since = h?.get('x-oldest-unread-since') ?? '';
  const category = h?.get('x-oldest-unread-kind') ?? '';
  // what cannot be read is left out: the pages then go on by their own length
  return {
    total: Number.isInteger(total) ? total : undefined,
    oldest:
      Date.parse(since) && isKey(`near.category.${category}`) ? { since, category: category as Category } : undefined,
  };
}
export interface Sanction {
  id: string;
  kind: Kind;
  reason: { uz?: string };
  from: string;
  until: string | null;
  revokedAt: string | null;
}
export interface Report {
  subject: Subject;
  category: Category;
  body: string | null;
  /** The reported player's last lines that the reporter was sent, written down by the game server. */
  heard?: { at: string; text: string }[] | null;
  at: string;
  reporter: string;
}
export interface CaseFile {
  player: string;
  name: string;
  state: 'open' | 'assigned' | 'decided' | 'appealed' | 'closed';
  /** The newest report: a decision says it has read up to it. */
  latest: string;
  reports: Report[];
  sanctions: Sanction[];
}
export interface Appeal {
  id: string;
  body: string;
  at: string;
  kind: Kind;
  reason: { uz?: string };
  player: string;
  name: string;
  /** What the sanction was given for: the first fifty, of `total`. */
  reports: Report[];
  total: number;
  /** This moderator gave the sanction or reported its player: somebody else judges. */
  own: boolean;
}
/** An empty one closes the case with nothing. */
export interface Decision {
  sanction?: { kind: Kind; reason: string; hours?: number };
}

export type Trouble =
  | 'signed-out'
  /** The sign-in is older than the service takes from a moderator. */
  | 'stale'
  | 'not-moderator'
  | 'own-case'
  /** Somebody said something more about the player since the case was read. */
  | 'newer'
  | 'gone'
  /** Staff may search thirty times in ten minutes. */
  | 'too-many'
  /** A guest's sealed code that has run out. */
  | 'dead-code'
  | 'failed';
export type Answer<T> = { data: T } | { trouble: Trouble };

export function storedSession(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

async function troubleOf(r: Response): Promise<Trouble> {
  if (r.status === 401) return 'signed-out';
  if (r.status === 429) return 'too-many';
  // the service tells these apart only by the words of its refusal
  const { message = '' } = (await r.json().catch(() => ({}))) as { message?: string };
  if (r.status === 403) {
    if (message === 'sign in again first') return 'stale';
    return message.endsWith('somebody else') ? 'own-case' : 'not-moderator';
  }
  if (message === 'a newer report') return 'newer';
  if (message === 'that code does not work any more') return 'dead-code';
  // another moderator was quicker
  return r.status === 404 || r.status === 409 ? 'gone' : 'failed';
}

/** What the service tells staff about one account. */
export interface Card {
  name: string;
  state: 'guest' | 'active' | 'suspended' | 'deletion_requested';
  /** A guest has no lasting code. */
  code?: string;
  reports: number;
  sanctions: Sanction[];
}

/** The machine under the servers, in bytes; `load` is the processor's over 1, 5 and 15 minutes, of `cores`. */
export interface Machine {
  cores: number;
  load: number[];
  memory: { total: number; free: number };
  disk: { total: number; free: number };
  database: number;
}

/** What to ask for what was typed: a name is a word and a number, a code has no space. */
export function find(typed: string): `/staff/players?${string}` | undefined {
  const s = typed.trim().replace(/\s+/g, ' ');
  if (!s) return;
  if (s.includes(' ')) return `/staff/players?name=${encodeURIComponent(s)}`;
  // the ten letters and digits of a code are capitals; a longer, sealed one is left as it is
  return `/staff/players?code=${encodeURIComponent(/^[a-z0-9]{10}$/i.test(s) ? s.toUpperCase() : s)}`;
}

export type Client = ReturnType<typeof client>;

/** `session` is asked before every call, so signing in or out in the game counts at once. A body makes it a POST. */
export function client(api: string, session: () => string | null, ask: typeof fetch = fetch) {
  return async function call<T>(path: `/${string}`, body?: object, head?: (h: Headers) => void): Promise<Answer<T>> {
    const token = session();
    if (!token) return { trouble: 'signed-out' };
    try {
      const r = await ask(api + path, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) return { trouble: await troubleOf(r) };
      head?.(r.headers);
      return { data: (r.status === 204 ? undefined : await r.json()) as T };
    } catch {
      return { trouble: 'failed' };
    }
  };
}

/** What the game server says about itself to anybody. */
export interface GameHealth {
  lines: number;
  players: number;
  tickMs: number;
  /** Mistakes caught since it started. */
  failures: number;
}
export interface Health {
  /** When this was asked: an old "up" must not pass for a new one. */
  at: string;
  /** Neither request got anywhere: the trouble may as well be this device's own network. */
  away: boolean;
  accounts: boolean;
  /** Missing when the game server does not answer. */
  game?: GameHealth;
}

/** Both services answer this without a sign-in, so looking leaves nothing in the audit log. */
export async function health(api: string, game: string, ask: typeof fetch = fetch): Promise<Health> {
  const look = async (url: string): Promise<unknown> => {
    try {
      const r = await ask(url, { signal: AbortSignal.timeout(8000) });
      // a web server with no such route answers with a page: not JSON, so not an answer
      return r.ok ? await r.json() : undefined;
    } catch {
      return null;
    }
  };
  const [accounts, told] = await Promise.all([look(`${api}/health`), look(game)]);
  return {
    at: new Date().toISOString(),
    away: accounts === null && told === null,
    accounts: (accounts as { ok?: boolean } | null | undefined)?.ok === true,
    game: typeof (told as GameHealth | null | undefined)?.players === 'number' ? (told as GameHealth) : undefined,
  };
}
