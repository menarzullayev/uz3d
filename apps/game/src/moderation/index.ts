// Bans, chat mutes and blocks, as the account service wrote them, applied to who is playing now.
import pg from 'pg';
import type { GameCtx, GameFeature, Identity, Player } from '../feature.ts';
import { isAccount } from '../save/saves.ts';
import { TICKET_SECONDS } from '../ticket.ts';

interface Rules {
  banned: boolean;
  muted: boolean;
  locked: boolean;
  /** Accounts this one does not want to meet. */
  blocked: Set<string>;
  /** Of those, the ones whose name this one is not told either: blocked by their own code, or a stored friend. */
  unseen: Set<string>;
  /** Of those, the ones a friendship ends with: blocked by their own code, or with no friendship stored. */
  ends: Set<string>;
  /** When what is here was asked of the database, ms of the monotonic clock: a clock set back must not keep it. */
  at: number;
}
const BANS = ['suspension', 'permanent_ban'];

declare module '../feature.ts' {
  interface GameServices {
    /**
     * By account. `blocked`: either of the two has blocked the other; true too while that cannot be said, of anybody
     * who is not playing for one: hide by it. `cut`: a block that has been read ends their friendship: end by this.
     */
    moderation: { blocked(a: string, b: string): boolean; cut(a: string, b: string): boolean };
  }
}

export function moderationFeature(o: { url?: string; everySeconds?: number; staleSeconds?: number } = {}): GameFeature {
  let pool: pg.Pool | undefined;
  let listener: pg.Client | undefined;
  let ctx: GameCtx;
  const inside = new Set<Player>();
  const rules = new Map<string, Rules>();
  /** When the API last ended sessions of an account, Unix seconds: a ticket signed by then is no way back in. */
  const out = new Map<string, number>();
  /**
   * Who has no block and whose rules are fresh (or who cannot have any). Between two of them there is nothing to hide,
   * and that is asked for every body in sight every tick. Whoever is not here is looked at in full.
   */
  const clear = new Set<string>();
  const every = o.everySeconds ?? 10;
  const stale = (o.staleSeconds ?? 60) * 1000;
  let since = 0;
  let busy = false;

  const read = async (accounts: string[]) => {
    if (!pool || !accounts.length) return;
    const at = performance.now();
    const [sanctions, blocks, gone] = await Promise.all([
      pool.query<{ account_id: string; kind: string }>(
        `select account_id, kind from social.sanction
         where account_id = any($1::uuid[]) and revoked_at is null and active @> now()`,
        [accounts],
      ),
      // By the code of a visit a stored friendship is not ended, only hidden: a friend gone from the list would say
      // whose code it was.
      pool.query<{ account_id: string; blocked_id: string; named: boolean; friend: boolean }>(
        `select account_id, blocked_id, guest_code = '' as named,
           exists (select from social.friendship f
             where (f.requester_id, f.addressee_id) in ((b.account_id, b.blocked_id), (b.blocked_id, b.account_id))) as friend
         from iam.block b where account_id = any($1::uuid[])`,
        [accounts],
      ),
      // the owner has asked for the account to be removed: whoever still plays on it stops
      pool.query<{ id: string }>(
        `select id from iam.account where id = any($1::uuid[]) and state in ('deletion_requested', 'deleted')`,
        [accounts],
      ),
    ]);
    // an answer asked for earlier that comes later says nothing new
    const fresh = new Map<string, Rules>();
    for (const a of accounts)
      if (!((rules.get(a)?.at ?? 0) > at))
        fresh.set(a, {
          banned: false,
          muted: false,
          locked: false,
          blocked: new Set(),
          unseen: new Set(),
          ends: new Set(),
          at,
        });
    for (const [a, r] of fresh) rules.set(a, r);
    for (const { account_id, kind } of sanctions.rows) {
      const r = fresh.get(account_id);
      if (!r) continue;
      r.banned ||= BANS.includes(kind);
      r.muted ||= kind === 'text_mute';
      r.locked ||= kind === 'trade_lock';
    }
    for (const b of blocks.rows) {
      const r = fresh.get(b.account_id);
      r?.blocked.add(b.blocked_id);
      if (b.named || b.friend) r?.unseen.add(b.blocked_id);
      if (b.named || !b.friend) r?.ends.add(b.blocked_id);
    }
    for (const [a, r] of fresh)
      if (r.blocked.size) clear.delete(a);
      else clear.add(a);
    for (const { id } of gone.rows) {
      const r = fresh.get(id);
      if (r) r.banned = true;
    }
  };
  // also for whoever held a ticket ready, or was on the way in when the notice came
  const signedOut = (who: Identity) => (who.issued ?? Infinity) <= (out.get(who.account) ?? -Infinity);
  /** The line is closed; asking for a new ticket then says that the account may not play. */
  const enforce = () => {
    for (const p of [...inside])
      if (rules.get(p.account)?.banned) ctx.kick(p.body.id, 'banned');
      else if (signedOut(p)) ctx.kick(p.body.id, 'signed-out');
  };

  const report = (e: Error) => console.error('moderation database:', e.message);
  /** Said to have changed. One read at a time, however fast the notices come. */
  const changed = new Set<string>();
  let reading = false;
  const reread = () => {
    if (reading || !changed.size) return;
    reading = true;
    const accounts = [...changed];
    changed.clear();
    read(accounts)
      .then(enforce, (e: Error) => {
        report(e);
        // what is known to be out of date is not trusted until the next look answers
        for (const account of accounts) {
          const r = rules.get(account);
          if (r) r.at = -Infinity;
          clear.delete(account);
        }
      })
      .finally(() => {
        reading = false;
        reread();
      });
  };
  /**
   * A report has been made: what its reporter heard the reported player say in the last minutes goes with it, written
   * here and not typed by the reporter. Lines already there stay, whatever is said afterwards.
   */
  const evidence = async (id: string) => {
    if (!pool) return;
    const { rows } = await pool.query<{ reporter_id: string; target_account_id: string }>(
      'select reporter_id, target_account_id from social.report where id = $1',
      [id],
    );
    const r = rows[0];
    const lines = r && ctx.find('chat')?.heard(r.target_account_id, r.reporter_id);
    if (!lines?.length) return;
    await pool.query(
      `update social.report set heard = (
         select jsonb_agg(line order by n) from (
           select line, min(n) as n
           from jsonb_array_elements(coalesce(heard, '[]') || $2::jsonb) with ordinality as t(line, n)
           group by line order by n limit 500) as first)
       where id = $1`,
      [id, JSON.stringify(lines)],
    );
  };
  /** Reports made while nobody listened, as long as their lines can still be here. */
  const missed = async () => {
    const { rows } = await pool!.query<{ id: string }>(
      `select id from social.report where greatest(created_at, counted_at) > now() - interval '10 minutes'
       order by greatest(created_at, counted_at) desc limit 500`,
    );
    // one after another: the pool is small
    for (const { id } of rows) await evidence(id);
  };
  /** The API says who has changed their blocks, so it holds at once; the refresh below is what is left if it cannot. */
  const listen = () => {
    if (!o.url || listener) return;
    const client = new pg.Client({ connectionString: o.url, connectionTimeoutMillis: 3000, keepAlive: true });
    listener = client;
    const lost = (e?: Error) => {
      if (listener !== client) return;
      listener = undefined;
      if (e) report(e);
      client.end().catch(report);
    };
    client.on('error', lost);
    client.on('end', () => lost());
    client.on('notification', ({ channel, payload }) => {
      if (channel === 'report') return void evidence(payload!).catch(report);
      // The API has ended sessions of this account: a line opened before that is closed, and the client needs a live
      // session for a new ticket. shortcut: a notice missed while not listening is not repeated.
      if (payload?.startsWith('out:')) {
        out.set(payload.slice(4), Math.floor(ctx.now() / 1000));
        return enforce();
      }
      if (!payload || !rules.has(payload)) return;
      changed.add(payload);
      reread();
    });
    client
      .connect()
      .then(() => client.query('listen moderation; listen report'))
      // what was said while nobody listened
      .then(() => {
        for (const account of rules.keys()) changed.add(account);
        reread();
        // a failure here must not take the listener down
        missed().catch(report);
      })
      .catch(lost);
  };
  // Rules that could not be read yet, or not for a while, keep people apart: the next refresh tries again.
  const unread = (account: string) =>
    pool !== undefined && isAccount(account) && !(performance.now() - (rules.get(account)?.at ?? -Infinity) < stale);
  const blocked = (a: string, b: string) =>
    unread(a) || unread(b) || !!rules.get(a)?.blocked.has(b) || !!rules.get(b)?.blocked.has(a);
  const cut = (a: string, b: string) => !!rules.get(a)?.ends.has(b) || !!rules.get(b)?.ends.has(a);

  return {
    name: 'moderation',
    required: true,
    start(c) {
      ctx = c;
      c.provide('moderation', { blocked, cut });
      if (!o.url) return console.warn('DATABASE_URL is not set: bans, mutes and blocks are not applied');
      // without a limit one query that never answers would end the refreshing for good
      pool = new pg.Pool({ connectionString: o.url, max: 2, connectionTimeoutMillis: 3000, query_timeout: 3000 });
      pool.on('error', report);
      listen();
    },
    // asked before the welcome: a muted player has no moment to speak in
    async spawn(who) {
      if (!isAccount(who.account)) return undefined;
      // there from now on, so that a notice during the first read is not dropped; unread until that read answers
      if (!rules.has(who.account))
        rules.set(who.account, {
          banned: false,
          muted: false,
          locked: false,
          blocked: new Set(),
          unseen: new Set(),
          ends: new Set(),
          at: -Infinity,
        });
      await read([who.account]);
      return undefined;
    },
    turnsAway: (who) => (signedOut(who) ? 'signed-out' : undefined),
    join(p) {
      inside.add(p);
      if (!isAccount(p.account)) clear.add(p.account);
      // not from inside the join: the server has first to note that joining is under way
      queueMicrotask(enforce);
    },
    leave(p) {
      inside.delete(p);
      rules.delete(p.account);
      clear.delete(p.account);
    },
    // `trade_lock`: no gifts either way and no selling. Unread rules refuse too: money does not come back.
    refuses(p, msg) {
      const cmd = msg.type === 'play' ? msg.cmd : undefined;
      const trade = (cmd?.type === 'social' && cmd.do === 'gift') || (cmd?.type === 'property' && cmd.do === 'sell');
      if (!trade) return undefined;
      if (unread(p.account)) return 'wait';
      if (rules.get(p.account)?.locked) return 'trade-locked';
      const to = cmd.type === 'social' && cmd.do === 'gift' && [...inside].find((x) => x.body.id === cmd.id);
      if (!to) return undefined;
      if (unread(to.account)) return 'wait';
      // nor does one reach somebody locked: said as of a stranger, which tells nobody of the other's sanction
      return rules.get(to.account)?.locked ? 'no-friend-near' : undefined;
    },
    // a block works both ways; a mute is asked with the speaker as the listener too
    hears(to, from) {
      return !rules.get(from.account)?.muted && !blocked(from.account, to.account);
    },
    plain: (p) => clear.has(p.account),
    // Whether `to` is not told the name, number and code of `of`. Those of a guest are of one visit only, and leaving
    // them out would mark every later visit; so would leaving out, to the blocker, a stranger blocked by a visit's code.
    hides(of, to) {
      if (of.guest || !isAccount(of.account)) return false;
      if (unread(of.account) || unread(to.account)) return true;
      return !!rules.get(of.account)?.blocked.has(to.account) || !!rules.get(to.account)?.unseen.has(of.account);
    },
    tick(dt) {
      const now = performance.now();
      for (const [account, r] of rules) if (!(now - r.at < stale)) clear.delete(account);
      since += dt;
      if (since < every || busy) return;
      since = 0;
      listen();
      // of those who never came in, or had left before their read answered
      const here = new Set([...inside].map((p) => p.account).filter(isAccount));
      for (const account of rules.keys())
        if (!here.has(account) && unread(account)) {
          rules.delete(account);
          clear.delete(account);
        }
      // every ticket signed before these has long run out
      for (const [account, at] of out) if (at < ctx.now() / 1000 - 10 * TICKET_SECONDS) out.delete(account);
      busy = true;
      read([...here])
        .then(enforce, report)
        .finally(() => {
          busy = false;
        });
    },
    async stop() {
      const client = listener;
      listener = undefined;
      await client?.end().catch(report);
      await pool?.end();
    },
  };
}

export default moderationFeature({ url: process.env.DATABASE_URL });
