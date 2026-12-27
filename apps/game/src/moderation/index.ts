// Bans, chat mutes and blocks, as the account service wrote them, applied to who is playing now.
import pg from 'pg';
import type { GameCtx, GameFeature, Player } from '../feature.ts';
import { isAccount } from '../save/saves.ts';

interface Rules {
  banned: boolean;
  muted: boolean;
  /** Accounts this one does not want to meet in chat. */
  blocked: Set<string>;
}
const BANS = ['suspension', 'permanent_ban'];

declare module '../feature.ts' {
  interface GameServices {
    /**
     * By account: whether either of the two has blocked the other. True too while that cannot be said, of anybody who
     * is not playing for one: hide by it, never end a friendship by it.
     */
    moderation: { blocked(a: string, b: string): boolean };
  }
}

export function moderationFeature(o: { url?: string; everySeconds?: number } = {}): GameFeature {
  let pool: pg.Pool | undefined;
  let ctx: GameCtx;
  const inside = new Set<Player>();
  const rules = new Map<string, Rules>();
  const every = o.everySeconds ?? 10;
  let since = 0;
  let busy = false;

  const read = async (accounts: string[]) => {
    if (!pool || !accounts.length) return;
    const [sanctions, blocks, gone] = await Promise.all([
      pool.query<{ account_id: string; kind: string }>(
        `select account_id, kind from social.sanction
         where account_id = any($1::uuid[]) and revoked_at is null and active @> now()`,
        [accounts],
      ),
      pool.query<{ account_id: string; blocked_id: string }>(
        'select account_id, blocked_id from iam.block where account_id = any($1::uuid[])',
        [accounts],
      ),
      // the owner has asked for the account to be removed: whoever still plays on it stops
      pool.query<{ id: string }>(
        `select id from iam.account where id = any($1::uuid[]) and state in ('deletion_requested', 'deleted')`,
        [accounts],
      ),
    ]);
    for (const a of accounts) rules.set(a, { banned: false, muted: false, blocked: new Set() });
    for (const { account_id, kind } of sanctions.rows) {
      const r = rules.get(account_id)!;
      r.banned ||= BANS.includes(kind);
      r.muted ||= kind === 'text_mute';
    }
    for (const b of blocks.rows) rules.get(b.account_id)!.blocked.add(b.blocked_id);
    for (const { id } of gone.rows) rules.get(id)!.banned = true;
  };
  /** The line is closed; asking for a new ticket then says that the account may not play. */
  const enforce = () => {
    for (const p of [...inside]) if (rules.get(p.account)?.banned) ctx.kick(p.body.id, 'banned');
  };

  // rules that could not be read yet keep people apart: the next refresh tries again
  const unread = (account: string) => pool !== undefined && isAccount(account) && !rules.has(account);
  const blocked = (a: string, b: string) =>
    unread(a) || unread(b) || !!rules.get(a)?.blocked.has(b) || !!rules.get(b)?.blocked.has(a);

  return {
    name: 'moderation',
    start(c) {
      ctx = c;
      c.provide('moderation', { blocked });
      if (!o.url) return console.warn('DATABASE_URL is not set: bans, mutes and blocks are not applied');
      // without a limit one query that never answers would end the refreshing for good
      pool = new pg.Pool({ connectionString: o.url, max: 2, connectionTimeoutMillis: 3000, query_timeout: 3000 });
      pool.on('error', (e) => console.error('moderation database:', e.message));
    },
    // asked before the welcome: a muted player has no moment to speak in
    async spawn(who) {
      if (isAccount(who.account)) await read([who.account]);
      return undefined;
    },
    join(p) {
      inside.add(p);
      // not from inside the join: the server has first to note that joining is under way
      queueMicrotask(enforce);
    },
    leave(p) {
      inside.delete(p);
      rules.delete(p.account);
    },
    // a block works both ways; a mute is asked with the speaker as the listener too
    hears(to, from) {
      return !rules.get(from.account)?.muted && !blocked(from.account, to.account);
    },
    tick(dt) {
      since += dt;
      if (since < every || busy) return;
      since = 0;
      busy = true;
      read([...new Set([...inside].map((p) => p.account).filter(isAccount))])
        .then(enforce, (e: Error) => console.error('moderation database:', e.message))
        .finally(() => {
          busy = false;
        });
    },
    stop: async () => pool?.end(),
  };
}

export default moderationFeature({ url: process.env.DATABASE_URL });
