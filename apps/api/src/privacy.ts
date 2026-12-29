// What a player can do with what is kept about them (take it, have it removed, see and end the ways in), and how long
// the rest is kept. A feature that starts writing about a player adds its table to `export` and to `erase` here.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { Current, fresh, type Session, SessionGuard, today } from './auth.ts';
import { Db, type Tables } from './db.ts';
import { CODE_DAYS } from './guest-code.ts';
import { Limit } from './limit.ts';
import { ordersOf } from './pay.ts';

/** A signed-in player who asked to be removed can still come back for this long, by signing in. */
const GRACE_DAYS = 14;
/** A guest who never played and has not come for this long is removed. */
const IDLE_DAYS = 30;
/** Ended sessions, and the words of closed reports and appeals. */
const SESSION_DAYS = 30;
const WORDS_DAYS = 365;
/** Faults and frame rates from players' devices (faults.ts). */
const FAULT_DAYS = 30;
/** A tester's report with its picture stays longer: it is work to be done. */
const REPORT_DAYS = 90;
const HOUR = 3_600_000;
const days = (n: number) => sql<Date>`now() - make_interval(days => ${n})`;
/** A sanction of any kind that holds now: until it ends, the ways into the account stay as they are. */
const sanctioned = (q: Kysely<Tables>, account: string) =>
  q
    .selectFrom('social.sanction')
    .select('id')
    .where('account_id', '=', account)
    .where('revoked_at', 'is', null)
    .where(sql<boolean>`active @> now()`)
    .limit(1)
    .executeTakeFirst();
/** A guest who never played, has not come for long, and whom nothing still needs; `a` account, `p` player. */
const idle = sql<boolean>`a.state = 'guest' and p.last_position is null
  and coalesce(a.last_seen_at, a.created_at) < ${days(IDLE_DAYS)}
  and not exists (select from iam.identity i where i.account_id = a.id)
  and not exists (select from game.wallet w where w.player_id = p.id)
  and not exists (select from game.xp_entry x where x.player_id = p.id)
  and not exists (select from game.deed d where d.player_id = p.id)
  and not exists (select from game.player_place l where l.player_id = p.id)
  and not exists (select from social.report r join social.moderation_case c on c.id = r.case_id
    where a.id in (r.reporter_id, r.target_account_id) and c.state not in ('closed', 'decided'))
  and not exists (select from social.sanction s where s.account_id = a.id and s.revoked_at is null
    and s.kind <> 'warning' and (upper_inf(s.active) or upper(s.active) > now()))
  and not exists (select from iam.data_request r where r.account_id = a.id and r.kind = 'delete'
    and r.state = 'received')
  and not exists (select from iam.account_role r where r.account_id = a.id)`;

@Injectable()
export class Privacy implements OnApplicationBootstrap, OnApplicationShutdown {
  private timers: NodeJS.Timeout[] = [];
  constructor(private readonly db: Db) {}

  logoutAll(s: Session): Promise<void> {
    return this.endSessions(this.db.q, s.account);
  }

  onApplicationBootstrap() {
    const run = () => void this.sweep().catch((e: Error) => console.error('privacy sweep:', e.message));
    this.timers = [setTimeout(run, 60_000).unref(), setInterval(run, HOUR).unref()];
  }
  onApplicationShutdown() {
    for (const t of this.timers) clearTimeout(t);
  }

  /** Everything kept about one player, and nothing about others beyond their public codes. */
  async export(s: Session) {
    await fresh(this.db.q, s);
    const q = this.db.q;
    const me = s.account;
    const { player, ...account } = await q
      .selectFrom('iam.account as a')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .innerJoin('game.player as g', 'g.account_id', 'a.id')
      .select([
        'g.id as player',
        'a.public_code as code',
        'a.state',
        'a.birth_date as birthDate',
        'a.age_mode as ageMode',
        'a.country_code as country',
        'a.created_at as createdAt',
        'a.last_seen_at as lastSeenAt',
        'p.display_name as name',
        'p.handle',
        'p.bio',
        'p.visibility',
        sql<string | null>`ST_AsText(g.last_position)`.as('lastPosition'),
      ])
      .where('a.id', '=', me)
      .executeTakeFirstOrThrow();
    const [identities, sessions, money, experience, places, buildings, items, reports, sanctions, appeals] =
      await Promise.all([
        q
          .selectFrom('iam.identity')
          .select(['provider', 'subject', 'verified_at as verifiedAt', 'last_used_at as lastUsedAt'])
          .where('account_id', '=', me)
          .execute(),
        q
          .selectFrom('iam.session')
          .select(['created_at as createdAt', 'expires_at as expiresAt', 'revoked_at as revokedAt'])
          .where('account_id', '=', me)
          .orderBy('created_at', 'desc')
          .limit(1000)
          .execute(),
        q
          .selectFrom('game.wallet_entry as e')
          .innerJoin('game.wallet as w', 'w.id', 'e.wallet_id')
          .select(['e.delta', 'e.balance_after as balance', 'e.reason', 'e.created_at as at'])
          .where('w.player_id', '=', player)
          .orderBy('e.created_at', 'desc')
          .limit(10_000)
          .execute(),
        q
          .selectFrom('game.xp_entry as e')
          .innerJoin('game.xp_rule as r', 'r.id', 'e.rule_id')
          .select(['r.code as what', 'e.amount', 'e.created_at as at'])
          .where('e.player_id', '=', player)
          .orderBy('e.created_at', 'desc')
          .limit(10_000)
          .execute(),
        q
          .selectFrom('game.player_place')
          .select(['code', 'found_at as foundAt', 'photo_at as photoAt'])
          .where('player_id', '=', player)
          .execute(),
        q
          .selectFrom('game.deed')
          .select(['building_code as building', 'price', 'bought_at as boughtAt'])
          .where('player_id', '=', player)
          .execute(),
        q
          .selectFrom('game.inventory as v')
          .innerJoin('game.item as i', 'i.id', 'v.item_id')
          .select(['i.code', 'v.origin', 'v.created_at as since'])
          .where('v.player_id', '=', player)
          .execute(),
        q
          .selectFrom('social.report as r')
          .leftJoin('iam.account as t', 't.id', 'r.target_account_id')
          .select(['r.subject', 'r.category', 'r.body', 'r.created_at as at'])
          // who it was is not told of a report made by the code of a guest's visit
          .select(sql<string | null>`case when r.guest_code = '' then t.public_code end`.as('about'))
          .where('r.reporter_id', '=', me)
          // Older ones are either gone or part of a case about the other player: listing those that are left would
          // tell which joined a case. A copy made for a new case reads as the one it was made from.
          .where(sql<boolean>`r.created_at > ${days(CODE_DAYS)}`)
          .distinct()
          .execute(),
        q
          .selectFrom('social.sanction')
          .select(['kind', 'reason', sql<string>`active::text`.as('period'), 'revoked_at as revokedAt'])
          .where('account_id', '=', me)
          .execute(),
        q
          .selectFrom('social.appeal as a')
          .innerJoin('social.sanction as s', 's.id', 'a.sanction_id')
          .select(['a.body', 'a.state', 'a.created_at as at'])
          .where('s.account_id', '=', me)
          .execute(),
      ]);
    const raceTimes = await q
      .selectFrom('game.best_time as b')
      .innerJoin('game.race_track as t', 't.id', 'b.track_id')
      .select(['t.code as track', 'b.period', 'b.time_ms as ms', 'b.updated_at as at', 'b.ghost as path'])
      .where('b.player_id', '=', player)
      .execute();
    const achievements = await q
      .selectFrom('game.player_achievement as p')
      .innerJoin('game.achievement as a', 'a.id', 'p.achievement_id')
      .select(['a.code', 'p.unlocked_at as at'])
      .where('p.player_id', '=', player)
      .execute();
    const dailyTasks = await q
      .selectFrom('game.daily_task')
      .select([sql<string>`to_char(day, 'YYYY-MM-DD')`.as('day'), 'slot', 'code', 'mahalla', 'done', 'paid'])
      .where('player_id', '=', player)
      .orderBy('day')
      .orderBy('slot')
      .execute();
    const [friends, blocks, consents, settings, requests, ageChecks] = await Promise.all([
      q
        .selectFrom('social.friendship as f')
        .innerJoin('iam.account as t', (j) =>
          j.on(sql<boolean>`t.id = case when f.requester_id = ${me} then f.addressee_id else f.requester_id end`),
        )
        .select(['t.public_code as code', 'f.accepted_at as since'])
        .where((e) => e.or([e('f.requester_id', '=', me), e('f.addressee_id', '=', me)]))
        .execute(),
      q
        .selectFrom('iam.block as b')
        .innerJoin('iam.account as t', 't.id', 'b.blocked_id')
        .select('b.created_at as at')
        .select(sql<string | null>`case when b.guest_code = '' then t.public_code end`.as('code'))
        .where('b.account_id', '=', me)
        .execute(),
      q
        .selectFrom('iam.consent as c')
        .innerJoin('iam.consent_document as d', 'd.id', 'c.document_id')
        .select(['d.kind', 'd.version', 'c.granted_at as grantedAt', 'c.withdrawn_at as withdrawnAt'])
        .where('c.account_id', '=', me)
        .execute(),
      q.selectFrom('iam.setting').select(['scope', 'values_json as values']).where('account_id', '=', me).execute(),
      q
        .selectFrom('iam.data_request')
        .select(['kind', 'state', 'created_at as at'])
        .where('account_id', '=', me)
        .execute(),
      q
        .selectFrom('iam.age_verification')
        .select(['method', 'is_adult as adult', 'checked_at as at'])
        .where('account_id', '=', me)
        .execute(),
    ]);
    const orders = await ordersOf(q, me);
    // the code itself is not kept, only its hash, and gone a day after. Whether somebody came by it is about that
    // somebody too, and is not given
    const links = await q
      .selectFrom('social.invite')
      .select('created_at as createdAt')
      .where('account_id', '=', me)
      .execute();
    await q
      .insertInto('iam.data_request')
      .values({ account_id: me, kind: 'export', state: 'done', due_at: new Date() })
      .execute();
    const openings = await q
      .selectFrom('game.loot_opening as o')
      .innerJoin('game.loot_drop as d', 'd.id', 'o.drop_id')
      .innerJoin('game.item as i', 'i.id', 'd.item_id')
      .innerJoin('game.loot_box_version as v', 'v.id', 'o.box_version_id')
      .select(['i.code', 'o.roll', 'o.pool', 'v.table_hash as table', 'o.created_at as at'])
      // one written without its payment is paired by the time, when one fits
      .select(
        sql<string | null>`coalesce(
          (select (-e.delta)::text from game.wallet_entry e where e.id = o.wallet_entry_id),
          (select (-min(e.delta))::text from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
           where o.wallet_entry_id is null and w.player_id = o.player_id and e.reason = 'loot_box'
             and e.created_at = o.created_at having count(*) = 1))`.as('price'),
      )
      .where('o.player_id', '=', player)
      .orderBy('o.created_at', 'desc')
      .limit(10_000)
      .execute();
    return {
      friendLinks: links,
      raceTimes,
      achievements,
      dailyTasks,
      account,
      openings,
      identities,
      sessions,
      money,
      experience,
      places,
      buildings,
      items,
      reports,
      sanctions,
      appeals,
      orders,
      friends,
      blocks,
      consents,
      settings,
      requests,
      ageChecks,
    };
  }

  /** `code` is the player's own, typed again: this is not a thing to do by one stray request. */
  requestDeletion(s: Session, code: string): Promise<{ due: Date }> {
    return this.db.q.transaction().execute(async (q) => {
      const a = await q
        .selectFrom('iam.account')
        .select(['public_code', 'state'])
        .where('id', '=', s.account)
        .forNoKeyUpdate()
        .executeTakeFirstOrThrow();
      if (code !== a.public_code) throw new BadRequestException('that is not your code');
      await fresh(q, s);
      // a guest cannot come back anyway; the hour lets the game server close their line and save first
      const due = new Date(Date.now() + (a.state === 'guest' ? HOUR : GRACE_DAYS * 24 * HOUR));
      await q.updateTable('iam.account').set({ state: 'deletion_requested' }).where('id', '=', s.account).execute();
      await q
        .insertInto('iam.data_request')
        .values({ account_id: s.account, kind: 'delete', state: 'received', due_at: due })
        .execute();
      await this.endSessions(q, s.account);
      return { due };
    });
  }

  identities(s: Session) {
    return this.db.q
      .selectFrom('iam.identity')
      .select(['provider', 'verified_at as verifiedAt', 'last_used_at as lastUsedAt'])
      .where('account_id', '=', s.account)
      .orderBy('created_at')
      .execute();
  }

  /** Never the last one: nobody could get in again. Other sessions end, whoever they belong to. */
  unlink(s: Session, provider: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      // the same lock as adding a sign-in takes
      await q.selectFrom('iam.account').select('id').where('id', '=', s.account).forUpdate().execute();
      await fresh(q, s);
      // taking a sign-in off would free it for a new account without the sanction
      if (await sanctioned(q, s.account)) throw new ForbiddenException('not while a sanction holds');
      const all = await q
        .selectFrom('iam.identity')
        .select(['id', 'provider'])
        .where('account_id', '=', s.account)
        .execute();
      const found = all.find((i) => i.provider === provider);
      if (!found) throw new NotFoundException('no such sign-in');
      if (all.length < 2) throw new ConflictException('that is the only way in');
      await q.deleteFrom('iam.identity').where('id', '=', found.id).execute();
      await this.endSessions(q, s.account, s.id);
    });
  }

  private async endSessions(q: Kysely<Tables>, account: string, except?: string): Promise<void> {
    await q
      .updateTable('iam.session')
      .set({ revoked_at: new Date() })
      .where('account_id', '=', account)
      .where('revoked_at', 'is', null)
      .$if(!!except, (u) => u.where('id', '<>', except!))
      .execute();
    // the game closes the lines that are open with this account
    await sql`select pg_notify('moderation', ${`out:${account}`})`.execute(q);
  }

  /** The newest published text of each kind, and what this player said to it. */
  documents(s: Session) {
    return this.db.q
      .selectFrom('iam.consent_document as d')
      .leftJoin('iam.consent as c', (j) => j.onRef('c.document_id', '=', 'd.id').on('c.account_id', '=', s.account))
      .distinctOn('d.kind')
      .select(['d.id', 'd.kind', 'd.version', 'd.body', 'c.granted_at as grantedAt', 'c.withdrawn_at as withdrawnAt'])
      .where(sql<boolean>`d.published_at <= now()`)
      .orderBy('d.kind')
      .orderBy('d.published_at', 'desc')
      .execute();
  }

  async consent(s: Session, document: string): Promise<void> {
    const d = await this.db.q
      .selectFrom('iam.consent_document')
      .select('kind')
      .where('id', '=', document)
      .where(sql<boolean>`published_at <= now()`)
      .executeTakeFirst();
    if (!d) throw new NotFoundException('no such document');
    if (d.kind === 'minor') throw new ForbiddenException('a parent gives this');
    const granted_at = new Date();
    await this.db.q
      .insertInto('iam.consent')
      .values({ account_id: s.account, document_id: document, given_by_id: s.account, granted_at })
      .onConflict((c) => c.columns(['account_id', 'document_id']).doUpdateSet({ granted_at, withdrawn_at: null }))
      .execute();
  }

  async withdraw(s: Session, document: string): Promise<void> {
    await this.db.q
      .updateTable('iam.consent')
      .set({ withdrawn_at: new Date() })
      .where('account_id', '=', s.account)
      .where('document_id', '=', document)
      .where('withdrawn_at', 'is', null)
      .execute();
  }

  /**
   * What has to go by now. Safe to run in several processes at once, and again after being killed. A step or a
   * removal that fails is said and left for the next run; the others are done.
   */
  async sweep(): Promise<void> {
    await this.step('removals', () => this.eraseDue());
    await this.step('idle guests', () => this.removeIdleGuests());
    await this.step('old sessions', () =>
      this.db.q
        .deleteFrom('iam.session')
        .where((e) => e.or([e('expires_at', '<', days(SESSION_DAYS)), e('revoked_at', '<', days(SESSION_DAYS))]))
        .execute(),
    );
    await this.step('old daily tasks', async () => {
      const old = sql<Date>`${today} - 60`;
      await this.db.q.deleteFrom('game.daily_task').where('day', '<', old).execute();
      await this.db.q.deleteFrom('game.daily_closed').where('day', '<', old).execute();
    });
    // last week's ranking is still shown (race.ts), and a week whose prizes are not paid yet waits for them
    await this.step('old weekly times', () =>
      this.db.q
        .deleteFrom('game.best_time')
        .where('period', 'like', 'w:%')
        .where(
          'period',
          '<',
          sql<string>`'w:' || to_char(date_trunc('week', now() at time zone 'Asia/Tashkent') - interval '7 days', 'YYYY-MM-DD')`,
        )
        .where(
          sql<boolean>`not exists (select from game.week_race w
            where w.paid_at is null and best_time.period = 'w:' || to_char(w.week, 'YYYY-MM-DD'))`,
        )
        .execute(),
    );
    // an hour's link: gone a day later, used or not
    await this.step('old friend links', () =>
      this.db.q.deleteFrom('social.invite').where('created_at', '<', days(1)).execute(),
    );
    // kept past erasure only while a sanction needs them
    await this.step('sign-ins of removed accounts', () =>
      sql`delete from iam.identity i using iam.account a where a.id = i.account_id and a.state = 'deleted'
        and not exists (select from social.sanction s where s.account_id = a.id and s.revoked_at is null
          and s.active @> now())`.execute(this.db.q),
    );
    // Nothing can enforce what hangs on a removed account without a sign-in: it gets an end, and goes with it.
    await this.step('sanctions of removed guests', () =>
      sql`update social.sanction s set active = tstzrange(lower(s.active), now() + make_interval(days => ${WORDS_DAYS}))
        from iam.account a where a.id = s.account_id and a.state = 'deleted' and upper_inf(s.active)
          and not exists (select from iam.identity i where i.account_id = a.id)`.execute(this.db.q),
    );
    await this.step('ended sanctions of removed accounts', () =>
      sql`with gone as (select s.id from social.sanction s join iam.account a on a.id = s.account_id
          where a.state = 'deleted' and upper(s.active) < now()
            and not exists (select from iam.identity i where i.account_id = a.id)),
        words as (delete from social.appeal where sanction_id in (select id from gone))
        delete from social.sanction where id in (select id from gone)`.execute(this.db.q),
    );
    // no moderator ever sees these, and the reporter is not shown older ones
    await this.step('reports outside any case', () =>
      sql`delete from social.report r where r.case_id is null and r.created_at < ${days(CODE_DAYS)}
        and not exists (select from social.voice_clip v where v.report_id = r.id)`.execute(this.db.q),
    );
    // the mark counts one network's reports together while they wait; its key is gone after a day anyway
    await this.step('report network marks', () =>
      sql`update social.report r set network = null
        where r.network is not null and coalesce(r.counted_at, r.created_at) < ${days(1)}
          and not exists (select from social.moderation_case c where c.id = r.case_id
            and (c.state in ('open', 'assigned') or c.updated_at > ${days(1)}))`.execute(this.db.q),
    );
    await this.step('old report words', () =>
      sql`update social.report r set body = null, heard = null from social.moderation_case c
        where r.case_id = c.id and (r.body is not null or r.heard is not null) and c.state in ('closed', 'decided')
          and c.updated_at < ${days(WORDS_DAYS)}`.execute(this.db.q),
    );
    await this.step('old appeal words', () =>
      this.db.q
        .updateTable('social.appeal')
        .set({ body: '' })
        .where('state', '<>', 'pending')
        .where('body', '<>', '')
        .where('updated_at', '<', days(WORDS_DAYS))
        .execute(),
    );
    // nothing here says who: it has no export and no erase, only an end. The samples first: they point at the fault.
    await this.step('old fault samples', () =>
      this.db.q.deleteFrom('ops.client_error_sample').where('created_at', '<', days(FAULT_DAYS)).execute(),
    );
    await this.step('faults not seen for long', () =>
      this.db.q.deleteFrom('ops.client_error').where('last_seen_at', '<', days(FAULT_DAYS)).execute(),
    );
    await this.step('old tester reports', () =>
      sql`with old as (select id from ops.support_ticket
          where topic = 'bug' and account_id is null and created_at < ${days(REPORT_DAYS)}),
        words as (delete from ops.support_message where ticket_id in (select id from old))
        delete from ops.support_ticket where id in (select id from old)`.execute(this.db.q),
    );
    await this.step('old frame rates', () =>
      this.db.q.deleteFrom('ops.perf_sample').where('at', '<', days(FAULT_DAYS)).execute(),
    );
  }

  private async step(name: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (e) {
      console.error(`privacy sweep, ${name}:`, (e as Error).message);
    }
  }

  private async eraseDue(): Promise<void> {
    const due = await this.db.q
      .selectFrom('iam.data_request')
      .select(['id', 'account_id'])
      .where('kind', '=', 'delete')
      .where('state', '=', 'received')
      .where(sql<boolean>`due_at <= now()`)
      .orderBy('due_at')
      .limit(1000)
      .execute();
    for (const r of due) await this.step(`removal ${r.id}`, () => this.eraseOne(r.id, r.account_id));
  }

  /** One due request, in one transaction. */
  private eraseOne(request: string, account: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      // the account first, as signing in does: one of the two waits and then sees what the other did
      const { state } = await q
        .selectFrom('iam.account')
        .select('state')
        .where('id', '=', account)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const still = await q
        .selectFrom('iam.data_request')
        .select('id')
        .where('id', '=', request)
        .where('state', '=', 'received')
        .forUpdate()
        .executeTakeFirst();
      if (!still) return;
      const asked = state === 'deletion_requested';
      if (asked) await this.erase(q, account);
      await q
        .updateTable('iam.data_request')
        .set({ state: asked ? 'done' : 'rejected' })
        .where('id', '=', request)
        .execute();
    });
  }

  /**
   * The row of the account stays, without a name: money records, reports and sanctions point to it and are needed
   * for others. A ban keeps the sign-in as well, so that asking to be removed is no way out of it.
   */
  private async erase(q: Kysely<Tables>, account: string): Promise<void> {
    const { id: player } = await q
      .selectFrom('game.player')
      .select('id')
      .where('account_id', '=', account)
      .executeTakeFirstOrThrow();
    // a guest's consent proves nothing about anybody any more: it goes with them
    await sql`delete from iam.consent c where c.account_id = ${account}
      and not exists (select from iam.identity i where i.account_id = ${account})`.execute(q);
    if (!(await sanctioned(q, account))) await q.deleteFrom('iam.identity').where('account_id', '=', account).execute();
    await q.deleteFrom('iam.age_verification').where('account_id', '=', account).execute();
    await q.deleteFrom('iam.session').where('account_id', '=', account).execute();
    await q.deleteFrom('social.invite').where('account_id', '=', account).execute();
    await q.deleteFrom('game.best_time').where('player_id', '=', player).execute();
    await q.deleteFrom('game.player_achievement').where('player_id', '=', player).execute();
    await q.deleteFrom('game.daily_task').where('player_id', '=', player).execute();
    await q.deleteFrom('iam.device').where('account_id', '=', account).execute();
    await q.deleteFrom('iam.setting').where('account_id', '=', account).execute();
    await q.updateTable('social.report').set({ network: null }).where('reporter_id', '=', account).execute();
    await q
      .deleteFrom('iam.block')
      .where((e) => e.or([e('account_id', '=', account), e('blocked_id', '=', account)]))
      .execute();
    await q
      .deleteFrom('social.friendship')
      .where((e) => e.or([e('requester_id', '=', account), e('addressee_id', '=', account)]))
      .execute();
    await q.deleteFrom('game.player_place').where('player_id', '=', player).execute();
    await q.deleteFrom('game.deed').where('player_id', '=', player).execute();
    await q.deleteFrom('game.inventory').where('player_id', '=', player).execute();
    await q.deleteFrom('game.inventory_log').where('player_id', '=', player).execute();
    await q
      .updateTable('game.player')
      .set({ last_position: null, last_heading_deg: null, title_code: null })
      .where('id', '=', player)
      .execute();
    await sql`update social.appeal set body = '' where sanction_id in
      (select id from social.sanction where account_id = ${account})`.execute(q);
    await q
      .updateTable('iam.profile')
      .set({
        display_name: 'Öçirilgan',
        handle: null,
        bio: null,
        avatar_media_id: null,
        home_unit_id: null,
        visibility: 'private',
      })
      .where('account_id', '=', account)
      .execute();
    await q
      .updateTable('iam.account')
      .set({
        state: 'deleted',
        birth_date: null,
        last_seen_at: null,
        language_id: null,
        public_code: sql<string>`'X' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 15))`,
      })
      .where('id', '=', account)
      .execute();
  }

  /** A guest who never played leaves nothing worth keeping. */
  private async removeIdleGuests(): Promise<void> {
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const { rows } = await sql<{ id: string }>`
        select a.id from iam.account a join game.player p on p.account_id = a.id
        where a.id > ${after} and ${idle} order by a.id limit 500`.execute(this.db.q);
      if (!rows.length) return;
      for (const { id } of rows) {
        after = id;
        await this.step(`idle guest ${id}`, () => this.removeGuest(id));
      }
    }
  }

  private removeGuest(id: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      // locked, then looked at again: since the list was made they may have signed in or begun to play
      await q.selectFrom('iam.account').select('id').where('id', '=', id).forUpdate().execute();
      const { rows } = await sql`select 1 from iam.account a join game.player p on p.account_id = a.id
        where a.id = ${id} and ${idle}`.execute(q);
      if (!rows.length) return;
      const past = await sql`select 1
        where exists (select from social.report r where ${id} in (r.reporter_id, r.target_account_id))
          or exists (select from social.sanction s where s.account_id = ${id})
          or exists (select from social.moderation_case c where c.target_account_id = ${id})`.execute(q);
      // records point to the row: it stays without a name, like that of anybody who is removed
      if (past.rows.length) return this.erase(q, id);
      await q
        .deleteFrom('iam.block')
        .where((e) => e.or([e('account_id', '=', id), e('blocked_id', '=', id)]))
        .execute();
      await q.deleteFrom('social.invite').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.session').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.age_verification').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.consent').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.data_request').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.profile').where('account_id', '=', id).execute();
      const mine = q.selectFrom('game.player').select('id').where('account_id', '=', id);
      await q.deleteFrom('game.best_time').where('player_id', 'in', mine).execute();
      await q.deleteFrom('game.daily_task').where('player_id', 'in', mine).execute();
      await q.deleteFrom('game.player').where('account_id', '=', id).execute();
      await q.deleteFrom('iam.account').where('id', '=', id).execute();
    });
  }
}

const DELETE = z.strictObject({ confirm: z.string().max(16) });

@Controller()
@UseGuards(SessionGuard)
export class PrivacyController {
  private readonly exports = new Limit(Number(process.env.API_EXPORT_LIMIT ?? 3), HOUR);
  constructor(private readonly privacy: Privacy) {}

  @Get('me/export')
  @Header('Cache-Control', 'no-store')
  export(@Current() s: Session) {
    if (!this.exports.take(s.account)) throw new HttpException('too many exports', 429);
    return this.privacy.export(s);
  }

  @Post('me/delete')
  @HttpCode(200)
  requestDeletion(@Current() s: Session, @Body({ schema: DELETE }) body: z.infer<typeof DELETE>) {
    return this.privacy.requestDeletion(s, body.confirm);
  }

  @Get('me/identities')
  @Header('Cache-Control', 'no-store')
  identities(@Current() s: Session) {
    return this.privacy.identities(s);
  }

  @Delete('me/identities/:provider')
  @HttpCode(204)
  unlink(@Current() s: Session, @Param('provider') provider: string) {
    return this.privacy.unlink(s, provider);
  }

  @Post('auth/logout-all')
  @HttpCode(204)
  logoutAll(@Current() s: Session) {
    return this.privacy.logoutAll(s);
  }

  @Get('me/consents')
  @Header('Cache-Control', 'no-store')
  documents(@Current() s: Session) {
    return this.privacy.documents(s);
  }

  @Post('me/consents/:id')
  @HttpCode(204)
  consent(@Current() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.privacy.consent(s, id);
  }

  @Delete('me/consents/:id')
  @HttpCode(204)
  withdraw(@Current() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.privacy.withdraw(s, id);
  }
}
