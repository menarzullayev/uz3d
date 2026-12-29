// Reports, blocks, sanctions and appeals against them, and what a moderator does with all of it. Nothing is filtered
// automatically: people read the reports.
import { createHmac, randomBytes } from 'node:crypto';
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
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { network } from '@uz3d/game/network';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type Kysely, type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import { Auth, activeSanction, Current, may, type Session, SessionGuard } from './auth.ts';
import { Db, type Tables } from './db.ts';
import { CODE_DAYS, SEALED } from './guest-code.ts';
import { Limit } from './limit.ts';

/**
 * A guest's code and name last as long as the account, and players may be twelve: a moderator needs to tell cases
 * apart, not to know a guest again elsewhere. So a guest is `Mehmon` and a label that holds for one case only (the
 * appeal of its sanction carries the same one). Guest = had no way of signing in `at` that time: what was filed about a
 * guest stays a label after they sign in, and one who is being deleted is a guest still.
 */
const isGuest = (account: string, at: RawBuilder<unknown> = sql`now()`) =>
  sql<boolean>`not exists (select 1 from iam.identity i
    where i.account_id = ${sql.ref(account)} and i.created_at <= ${at})`;
const codeIn = (inCase: RawBuilder<unknown>, at: RawBuilder<unknown>, account: string, code: string) =>
  sql<string>`case when ${isGuest(account, at)}
    then '#' || upper(left(md5(${inCase}::text || ${sql.ref(account)}::text), 6)) else ${sql.ref(code)} end`;
const nameOf = (account: string, name: string, at?: RawBuilder<unknown>) =>
  sql<string>`case when ${isGuest(account, at)} then 'Mehmon' else ${sql.ref(name)} end`;

/** How soon somebody should look: 1 within a day, 2 within three, 3 within a week. */
const PRIORITY = {
  child_safety: 1,
  threat: 1,
  sexual: 2,
  hate: 2,
  privacy: 2,
  fraud: 3,
  cheating: 3,
  insult: 3,
  spam: 3,
  other: 3,
} as const;
const HOURS = { 1: 24, 2: 72, 3: 168 } as const;
/** How grave a report's kind is, the smallest first: a child's safety before all else of the same urgency. */
const GRAVITY = sql.join(
  Object.entries(PRIORITY).map(
    ([category, p]) => sql`when ${sql.lit(category)} then ${sql.lit(category === 'child_safety' ? 0 : p)}`,
  ),
  sql` `,
);

/** A report keeps its network as a keyed mark, so one network can be counted as one reporter. The key is made anew
 * each day and is in memory only, so no address can be had from what is kept.
 *
 * shortcut: one key for each process and each day, so a network counts again after a restart, a new day or with a
 * second process; a shared key when there are more processes. */
let key = { day: 0, bytes: Buffer.alloc(0) };
export function networkMark(ip: string, now = Date.now()): string {
  const day = Math.floor(now / 86_400_000);
  if (key.day !== day) key = { day, bytes: randomBytes(32) };
  return createHmac('sha256', key.bytes).update(network(ip, 48)).digest('base64url').slice(0, 22);
}

/**
 * The open cases in turns: every reporter is heard before anybody is heard twice. A reporter's cases are numbered, the
 * gravest first; then those of one network, every reporter's first before anybody's second, the gravest
 * a signed-in player's and the longest-playing first. A case's turn is the best number any of its reporters gave it.
 */
const turns = (states: string[]) => sql<{
  case_id: string;
  turn: string;
  gravity: number;
  signed: boolean;
  since: Date;
}>`(
  select case_id, min(turn) as turn, min(gravity) as gravity, bool_or(signed) as signed, min(since) as since
  from (
    select own.*,
      row_number() over (partition by source order by nth, gravity, signed desc, since, case_id) as turn
    from (
      select r.case_id, coalesce(max(r.network), r.reporter_id::text) as source,
        min(case r.category ${GRAVITY} end) as gravity, x.created_at as since, not ${isGuest('r.reporter_id')} as signed,
        row_number() over (partition by r.reporter_id order by min(case r.category ${GRAVITY} end), r.case_id) as nth
      from social.report r
      join social.moderation_case m on m.id = r.case_id and m.state = any(${states})
      join iam.account x on x.id = r.reporter_id
      group by r.case_id, r.reporter_id, x.id
    ) own
  ) numbered
  group by case_id
)`;
const SUBJECTS = ['message', 'voice', 'name', 'avatar', 'behaviour', 'cheating', 'other'] as const;
const KINDS = ['warning', 'text_mute', 'voice_mute', 'trade_lock', 'suspension', 'permanent_ban'] as const;
/** These end by themselves; a warning and a permanent ban have no length. */
const TIMED: readonly string[] = ['text_mute', 'voice_mute', 'trade_lock', 'suspension'];
const OPEN = ['open', 'assigned'];
const MOST_BLOCKS = 500;
/** What one account may file about one player in a day: a quarrel is not to become a flood. */
const MOST_ABOUT_ONE = 3;
/** Reports of one player in one open case after which only a new kind of complaint is added. */
const MOST_SAID = 5;
/** An appeal refused is final; of a permanent ban one more may be made this much later. */
const SECOND_APPEAL_DAYS = 30;
/** Of one case: in the list of appeals, and on its own page. */
const SHOWN = 50;
const READ = 200;
/** Words about a danger have a cap of their own, over all players: none of them may be lost behind the others. */
const MOST_DANGERS = 20;
const DANGERS: string[] = Object.entries(PRIORITY).flatMap(([category, p]) => (p === 1 ? [category] : []));

/**
 * A report that keeps a moderator from judging: theirs, about this player within a year (one that joined no case lasts
 * only as long as it is kept), or part of this case, however old.
 */
const reportedBy = (by: string, target: unknown, id: unknown) => sql<boolean>`exists (
  select 1 from social.report r where r.reporter_id = ${by} and (r.case_id = ${id}
    or r.target_account_id = ${target} and r.created_at > now() - interval '365 days'))`;

const CODE = z.string().regex(/^[0-9A-Z]{1,16}$/);
// PostgreSQL keeps no zero byte in a text
const words = (most: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(most)
    .refine((s) => !s.includes('\0'));
const REPORT = z.strictObject({
  // a public code, or the sealed code of a guest's visit
  player: z.union([CODE, z.string().regex(SEALED)]),
  subject: z.enum(SUBJECTS),
  category: z.enum(Object.keys(PRIORITY) as [keyof typeof PRIORITY]),
  body: words(1000).optional(),
});
const APPEAL = z.strictObject({ body: words(2000) });
const DECIDE = z.strictObject({
  // `latest` of the case as it was read: nothing is decided about a report nobody has seen
  seen: z.uuid(),
  sanction: z
    .strictObject({ kind: z.enum(KINDS), reason: words(1000), hours: z.int().min(1).max(8760).optional() })
    .refine((s) => TIMED.includes(s.kind) === (s.hours !== undefined), 'hours are for the sanctions that end')
    .optional(),
});
const OUTCOME = z.strictObject({ state: z.enum(['upheld', 'overturned']) });
const LIFT = z.strictObject({ reason: words(1000) });
/** `done` is what was decided or closed, the newest first. */
const CASES = z.enum(['open', 'assigned', 'decided', 'appealed', 'closed', 'done']).default('open');
const PAGE = z.coerce.number().int().min(0).max(100_000).default(0);
/** Only the cases that have a report of this kind. */
const KIND = z.enum(Object.keys(PRIORITY) as [keyof typeof PRIORITY]).optional();
const PER_PAGE = 100;
/** Of one exact name; names are not unique, and this is not a list to go through. */
const MOST_NAMED = 10;

@Injectable()
export class Moderation {
  constructor(
    private readonly db: Db,
    private readonly auth: Auth,
  ) {}

  private async player(q: Kysely<Tables>, code: string): Promise<string> {
    const sealed = SEALED.test(code);
    const id = sealed ? this.auth.codes?.open(code) : undefined;
    if (sealed && !id) throw new BadRequestException('that code does not work any more');
    if (!sealed && !CODE.safeParse(code).success) throw new NotFoundException('no such player');
    const a = await q
      .selectFrom('iam.account')
      .select('id')
      .where(id ? 'id' : 'public_code', '=', id ?? code)
      .where('state', '<>', 'deleted')
      .executeTakeFirst();
    if (!a) throw new NotFoundException('no such player');
    return a.id;
  }

  /**
   * The card of the player with this code, or of those with exactly this name: for who moderates, and each card shown is
   * logged. No birth date, nothing of how they sign in or from where, and no lasting code of a guest.
   */
  async cards(s: Session, by: { code: string } | { name: string }, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    const byCode = 'code' in by ? await this.player(this.db.q, by.code) : undefined;
    if (byCode === s.account) throw new ForbiddenException('a card about you is for somebody else');
    // shortcut: no index on the name, only staff ask; add one when the table is read in hundreds of thousands
    const found = await this.db.q
      .selectFrom('iam.account as a')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .select(['a.id', 'a.public_code as code', 'a.state'])
      .select([isGuest('a.id').as('guest'), nameOf('a.id', 'p.display_name').as('name')])
      .select((e) =>
        e
          .selectFrom('social.report')
          .select(({ fn }) => fn.countAll<string>().as('n'))
          .whereRef('target_account_id', '=', 'a.id')
          // as in the cases: a report that joined none is shown to nobody
          .where('case_id', 'is not', null)
          .as('reports'),
      )
      // by name only those who signed in: a guest found by `Mehmon 1234` could be known again from day to day
      .where((e) =>
        byCode
          ? e('a.id', '=', byCode)
          : e.and([e('p.display_name', '=', (by as { name: string }).name.normalize()), e.not(isGuest('a.id'))]),
      )
      .where('a.state', '<>', 'deleted')
      .where('a.id', '<>', s.account)
      .orderBy('a.created_at', 'desc')
      .limit(MOST_NAMED + 1)
      .execute();
    const players = [];
    for (const { id, code, guest, reports, ...shown } of found.slice(0, MOST_NAMED)) {
      // written before anything is answered: no card is seen unlogged
      await this.audit(this.db.q, s, 'moderation.player', 'account', id, { by: 'code' in by ? 'code' : 'name' }, ip);
      players.push({
        ...shown,
        code: guest ? undefined : code,
        reports: Number(reports),
        sanctions: await this.sanctions({ id: s.id, account: id }),
      });
    }
    return { players, more: found.length > MOST_NAMED };
  }

  /**
   * All reports about one player meet in one open case. Every one is answered alike, whether it joined the case or not:
   * an answer that differed would tell that two codes are one person. The same words by the same code are kept once,
   * with a count, so what the reporter's own data shows follows from what they sent and from nothing else.
   */
  report(s: Session, r: z.infer<typeof REPORT>, ip: string): Promise<void> {
    const mark = networkMark(ip);
    return this.db.q.transaction().execute(async (q) => {
      if (await activeSanction(q, s.account)) throw new ForbiddenException('suspended');
      const target = await this.player(q, r.player);
      if (target === s.account) throw new BadRequestException('that is you');
      // others reporting the same player wait here, so there is one open case and not two
      await q.selectFrom('iam.account').select('id').where('id', '=', target).forNoKeyUpdate().execute();
      const priority = PRIORITY[r.category];
      const due = sql<Date>`now() + make_interval(hours => ${HOURS[priority]})`;
      let found = await q
        .selectFrom('social.moderation_case')
        .select(['id', 'priority'])
        .where('target_account_id', '=', target)
        .where('state', 'in', OPEN)
        // a decision under way is waited for, and a case it closes is not added to
        .forNoKeyUpdate()
        .executeTakeFirst();
      const counted = await this.counts(q, s.account, target, found?.id, r);
      if (counted && !found)
        found = await q
          .insertInto('social.moderation_case')
          .values({ target_account_id: target, priority, due_at: due })
          .returning(['id', 'priority'])
          .executeTakeFirstOrThrow();
      else if (counted && found && priority < found.priority)
        await q
          .updateTable('social.moderation_case')
          .set({ priority, due_at: sql<Date>`least(due_at, ${due})` })
          .where('id', '=', found.id)
          .execute();

      const code = SEALED.test(r.player) ? r.player : '';
      const same = await q
        .selectFrom('social.report')
        .select(['id', 'case_id'])
        .where('reporter_id', '=', s.account)
        .where('target_account_id', '=', target)
        .where('guest_code', '=', code)
        .where('subject', '=', r.subject)
        .where('category', '=', r.category)
        .where('body', r.body ? '=' : 'is', r.body ?? null)
        .where(sql<boolean>`created_at > now() - make_interval(days => ${CODE_DAYS})`)
        .execute();
      // one still outside any case is taken into it; one inside is left as the record of what was decided
      const held = counted ? same.find((x) => !x.case_id) : same[0];
      const joins = counted ? { case_id: found!.id, counted_at: sql<Date>`clock_timestamp()` } : {};
      if (held)
        await q
          .updateTable('social.report')
          .set((e) => ({ ...joins, network: mark, repeats: e('repeats', '+', 1) }))
          .where('id', '=', held.id)
          .execute();
      const { id } =
        held ??
        (await q
          .insertInto('social.report')
          .values({
            reporter_id: s.account,
            target_account_id: target,
            subject: r.subject,
            category: r.category,
            body: r.body ?? null,
            guest_code: code,
            network: mark,
            // A copy for a new case reads, in the reporter's data, as the one they already made. Taken inside the
            // database: a Date would lose the microseconds.
            created_at: same[0] && sql<Date>`(select created_at from social.report where id = ${same[0].id})`,
            ...joins,
          })
          .returning('id')
          .executeTakeFirstOrThrow());
      // What the reporter heard the reported player say is added by the game server, to a report a moderator will read:
      // one that joined no case goes to the reporter's own in the open case, if there is one.
      const read =
        !counted && found
          ? await q
              .selectFrom('social.report')
              .select('id')
              .where('case_id', '=', found.id)
              .where('reporter_id', '=', s.account)
              .orderBy('counted_at', 'desc')
              .limit(1)
              .executeTakeFirst()
          : undefined;
      await sql`select pg_notify('report', ${read?.id ?? id})`.execute(q);
    });
  }

  /** Whether this report joins the open case, or makes one; `open` is that case. */
  private async counts(
    q: Kysely<Tables>,
    reporter: string,
    target: string,
    open: string | undefined,
    r: z.infer<typeof REPORT>,
  ): Promise<boolean> {
    const mine = await q
      .selectFrom('social.report')
      .select(['body', 'category', 'case_id'])
      .select(sql<boolean>`counted_at > now() - interval '1 day'`.as('today'))
      .where('reporter_id', '=', reporter)
      .where('target_account_id', '=', target)
      .where('case_id', 'is not', null)
      .execute();
    const inCase = mine.filter((x) => x.case_id === open);
    // the moderator has these words already
    const said = inCase.filter((x) => x.category === r.category);
    const heard = said.some((x) => !r.body || x.body === r.body);
    if (DANGERS.includes(r.category)) {
      if (heard) return false;
      const { n } = await q
        .selectFrom('social.report')
        .select(({ fn }) => fn.countAll<string>().as('n'))
        .where('reporter_id', '=', reporter)
        .where('category', 'in', DANGERS)
        .where(sql<boolean>`counted_at > now() - interval '1 day'`)
        .executeTakeFirstOrThrow();
      return Number(n) < MOST_DANGERS;
    }
    // new words are added to the case up to a point, so that one reporter cannot push everybody else's out of sight
    if (heard || (said.length > 0 && inCase.length >= MOST_SAID)) return false;
    return mine.filter((x) => x.today && !DANGERS.includes(x.category)).length < MOST_ABOUT_ONE;
  }

  /**
   * A block made by the code of a guest's visit leads to nobody, also after that guest signs in: its entry has only the
   * code it was made with, which takes it back and is not for showing.
   */
  async blocks(s: Session) {
    const list = await this.db.q
      .selectFrom('iam.block as b')
      .innerJoin('iam.account as a', 'a.id', 'b.blocked_id')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .select(['b.guest_code as sealed', 'a.public_code as code', 'p.display_name as name', 'b.created_at as since'])
      .where('b.account_id', '=', s.account)
      .orderBy('b.created_at', 'desc')
      .execute();
    return list.map(({ sealed, code, name, since }) =>
      sealed ? { code: sealed, name: 'Mehmon', guest: true, since } : { code, name },
    );
  }

  block(s: Session, code: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      const blocked = await this.player(q, code);
      if (blocked === s.account) throw new BadRequestException('that is you');
      // counting and adding must not be overtaken by the same account's other requests
      await q.selectFrom('iam.account').select('id').where('id', '=', s.account).forNoKeyUpdate().execute();
      const { n } = await q
        .selectFrom('iam.block')
        .select(({ fn }) => fn.countAll<string>().as('n'))
        .where('account_id', '=', s.account)
        .executeTakeFirstOrThrow();
      if (Number(n) >= MOST_BLOCKS) throw new ConflictException('too many blocked players');
      await q
        .insertInto('iam.block')
        .values({ account_id: s.account, blocked_id: blocked, guest_code: SEALED.test(code) ? code : '' })
        .onConflict((c) => c.doNothing())
        .execute();
      await this.tellGame(q, s.account);
      // A link handed out before may be in this person's hands, and a guest account they make now is not blocked.
      // Used ones go with them: a list that then held only some would say which had been used.
      await q.deleteFrom('social.invite').where('account_id', '=', s.account).execute();
      // And they are friends no longer: a friend sees where one is. Not by a sealed code: who then is missing from
      // the list of friends would say whose code it was. The game server hides that pair all the same.
      if (!SEALED.test(code))
        await sql`delete from social.friendship where (requester_id, addressee_id) in
          ((${s.account}::uuid, ${blocked}::uuid), (${blocked}::uuid, ${s.account}::uuid))`.execute(q);
    });
  }

  /** By the code the block was made with: a guest's entry is not reached through the public code. */
  async unblock(s: Session, code: string): Promise<void> {
    const mine = this.db.q.deleteFrom('iam.block').where('account_id', '=', s.account);
    // the stored code is matched as it is, however old
    if (SEALED.test(code)) await mine.where('guest_code', '=', code).execute();
    else
      await mine
        .where('blocked_id', '=', await this.player(this.db.q, code))
        .where('guest_code', '=', '')
        .execute();
    await this.tellGame(this.db.q, s.account);
  }

  /** The game server reads this account's rules again at once; inside a transaction, when it commits. */
  private async tellGame(q: Kysely<Tables>, account: string): Promise<void> {
    await sql`select pg_notify('moderation', ${account})`.execute(q);
  }

  sanctions(s: Session) {
    return this.db.q
      .selectFrom('social.sanction as s')
      .leftJoin('social.appeal as a', (on) =>
        on
          .onRef('a.sanction_id', '=', 's.id')
          .on('a.round', '=', (e) =>
            e.selectFrom('social.appeal').select(e.fn.max('round').as('n')).whereRef('sanction_id', '=', 's.id'),
          ),
      )
      .select([
        's.id',
        's.kind',
        's.reason',
        sql<Date>`lower(s.active)`.as('from'),
        sql<Date | null>`upper(s.active)`.as('until'),
        's.revoked_at as revokedAt',
        'a.state as appeal',
      ])
      .select(mayAppeal.as('mayAppeal'))
      .where('s.account_id', '=', s.account)
      .orderBy('s.created_at', 'desc')
      .limit(50)
      .execute();
  }

  /** An appeal for a sanction by the one it was given to: one, and a second for a permanent ban a month after. */
  appeal(s: Session, sanction: string, body: string): Promise<{ id: string }> {
    return this.db.q.transaction().execute(async (q) => {
      // every change to a sanction and its appeals locks the sanction first
      const found = await q
        .selectFrom('social.sanction as s')
        .leftJoin('social.appeal as a', (on) =>
          on
            .onRef('a.sanction_id', '=', 's.id')
            .on('a.round', '=', (e) =>
              e.selectFrom('social.appeal').select(e.fn.max('round').as('n')).whereRef('sanction_id', '=', 's.id'),
            ),
        )
        .select(['s.case_id', 'a.round'])
        .select(mayAppeal.as('may'))
        .where('s.id', '=', sanction)
        .where('s.account_id', '=', s.account)
        .where('s.revoked_at', 'is', null)
        .forNoKeyUpdate('s')
        .executeTakeFirst();
      if (!found) throw new NotFoundException('no such sanction');
      if (!found.may) throw new ConflictException('already appealed');
      const made = await q
        .insertInto('social.appeal')
        .values({ sanction_id: sanction, body, round: (found.round ?? 0) + 1 })
        .onConflict((c) => c.doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!made) throw new ConflictException('already appealed');
      if (found.case_id)
        await q
          .updateTable('social.moderation_case')
          .set({ state: 'appealed' })
          .where('id', '=', found.case_id)
          .execute();
      return made;
    });
  }

  private audit(
    q: Kysely<Tables>,
    s: Session,
    action: string,
    subject: string,
    id: string | null,
    after: object,
    ip: string,
  ) {
    return q
      .insertInto('iam.audit')
      .values({
        actor_id: s.account,
        action,
        subject_kind: subject,
        subject_id: id,
        after: JSON.stringify(after),
        ip,
      })
      .execute();
  }

  /** A page of the list, how long it is, and the report in it that has waited longest without being seen. */
  async cases(s: Session, state: string, page: number, kind: keyof typeof PRIORITY | undefined, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    // looking is logged as well: these are other people's quarrels
    await this.audit(this.db.q, s, 'moderation.list', 'moderation_case', null, { state, page, kind }, ip);
    const done = state === 'done';
    const states = done ? ['decided', 'closed'] : [state];
    const matching = this.db.q
      .selectFrom('social.moderation_case as c')
      .where('c.state', 'in', states)
      // who reported a moderator, and what they said, is for somebody else to read
      .where(sql<boolean>`c.target_account_id is distinct from ${s.account}`)
      .$if(kind !== undefined, (q) =>
        q.where(sql<boolean>`exists (select 1 from social.report k where k.case_id = c.id and k.category = ${kind})`),
      );
    const list = matching
      .innerJoin('iam.account as a', 'a.id', 'c.target_account_id')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .select((e) => [
        'c.id',
        'c.priority',
        'c.state',
        'c.due_at as due',
        codeIn(sql.ref('c.id'), sql.ref('c.created_at'), 'a.id', 'a.public_code').as('player'),
        nameOf('a.id', 'p.display_name', sql.ref('c.created_at')).as('name'),
        e
          .selectFrom('social.report')
          .select(({ fn }) => fn.countAll<string>().as('n'))
          .whereRef('case_id', '=', 'c.id')
          .as('reports'),
      ]);
    // the last change of a case that is done is what made it so: a decision, or the end of an appeal
    const sorted = done
      ? list.select('c.updated_at as at').orderBy('c.updated_at', 'desc')
      : list
          .leftJoin(turns(states).as('t'), 't.case_id', 'c.id')
          .orderBy('t.turn')
          .orderBy('t.gravity')
          // guest accounts cost nothing: what somebody who signed in says comes first
          .orderBy('t.signed', 'desc')
          .orderBy('t.since')
          .orderBy('c.due_at');
    const [found, { total }, waiting] = await Promise.all([
      sorted
        .orderBy('c.id')
        .limit(PER_PAGE)
        .offset(page * PER_PAGE)
        .execute(),
      matching.select(({ fn }) => fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      done
        ? undefined
        : matching
            .innerJoin('social.report as w', 'w.case_id', 'c.id')
            // what nobody has seen: of a case never opened, or said after it was opened last
            .where(sql<boolean>`w.counted_at > coalesce(c.read_at, '-infinity')`)
            .$if(kind !== undefined, (q) => q.where('w.category', '=', kind!))
            .select([sql<Date>`w.counted_at`.as('since'), 'w.category as kind'])
            .orderBy('w.counted_at')
            .orderBy(sql`case w.category ${GRAVITY} end`)
            .limit(1)
            .executeTakeFirst(),
    ]);
    return { list: found, total, waiting };
  }

  async one(s: Session, id: string, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    await this.audit(this.db.q, s, 'moderation.view', 'moderation_case', id, {}, ip);
    const found = await this.db.q
      .selectFrom('social.moderation_case as c')
      .innerJoin('iam.account as a', 'a.id', 'c.target_account_id')
      .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
      .select([
        'c.priority',
        'c.state',
        'c.target_account_id as target',
        codeIn(sql.ref('c.id'), sql.ref('c.created_at'), 'a.id', 'a.public_code').as('player'),
        nameOf('a.id', 'p.display_name', sql.ref('c.created_at')).as('name'),
      ])
      .where('c.id', '=', id)
      .executeTakeFirst();
    if (!found) throw new NotFoundException();
    const { target, ...shown } = found;
    if (target === s.account) throw new ForbiddenException('a case about you is for somebody else');
    // only a waiting case is marked: a change of one that is done would move it in the list and keep its words longer
    await this.db.q
      .updateTable('social.moderation_case')
      .set({ read_at: sql<Date>`now()` })
      .where('id', '=', id)
      .where('state', 'in', OPEN)
      .execute();
    // taken before the reports are read: one that comes in between is then newer than what was read
    const latest = await this.latest(this.db.q, id);
    const reports = await this.reports(id, READ);
    const earlier = await this.sanctions({ id: s.id, account: target! });
    return { ...shown, latest, reports, sanctions: earlier };
  }

  /** The newest report of the case: what a decision says it has read up to. */
  private async latest(q: Kysely<Tables>, id: string): Promise<string | undefined> {
    const newest = await q
      .selectFrom('social.report')
      .select('id')
      .where('case_id', '=', id)
      .orderBy('counted_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return newest?.id;
  }

  /**
   * The reports of a case in the order a moderator is shown them. As in the queue, a crowd of guests must not push what
   * a signed-in player said out of sight; nor, among either, may complaints about manners push out one about a danger.
   */
  private ordered(q: Kysely<Tables>, id: string) {
    return q
      .selectFrom('social.report as r')
      .innerJoin('iam.account as a', 'a.id', 'r.reporter_id')
      .where('r.case_id', '=', id)
      .orderBy(isGuest('a.id'))
      .orderBy(sql`r.category = any(${DANGERS})`, 'desc')
      .orderBy('r.counted_at')
      .orderBy('r.id');
  }

  private reports(id: string, most: number) {
    return this.ordered(this.db.q, id)
      .select(['r.subject', 'r.category', 'r.body', 'r.heard', 'r.counted_at as at'])
      .select(codeIn(sql.ref('r.case_id'), sql.ref('r.created_at'), 'a.id', 'a.public_code').as('reporter'))
      .limit(most)
      .execute();
  }

  /** What of a decided case its moderator has not read goes to a new open case about the same player. */
  private async carryOver(q: Kysely<Tables>, id: string, target: string, seen: string) {
    const read = this.ordered(q, id)
      .select('r.id')
      .where('r.counted_at', '<=', (e) => e.selectFrom('social.report').select('counted_at').where('id', '=', seen))
      .limit(READ);
    const kinds = await q
      .selectFrom('social.report')
      .select('category')
      .distinct()
      .where('case_id', '=', id)
      .where('id', 'not in', read)
      .execute();
    if (!kinds.length) return;
    const priority = Math.min(...kinds.map((k) => PRIORITY[k.category as keyof typeof PRIORITY])) as keyof typeof HOURS;
    const due = sql<Date>`now() + make_interval(hours => ${HOURS[priority]})`;
    const next = await q
      .insertInto('social.moderation_case')
      .values({ target_account_id: target, priority, due_at: due })
      .returning('id')
      .executeTakeFirstOrThrow();
    const moved = await q
      .updateTable('social.report')
      .set({ case_id: next.id })
      .where('case_id', '=', id)
      .where('id', 'not in', read)
      .returning('id')
      .execute();
    return { case: next.id, reports: moved.map((r) => r.id) };
  }

  private async reported(q: Kysely<Tables>, by: string, target: string, id: string | null): Promise<boolean> {
    const { rows } = await sql<{ yes: boolean }>`select ${reportedBy(by, target, id)} as yes`.execute(q);
    return rows[0]!.yes;
  }

  /** Closes an open case: with a sanction, or with nothing when the reports do not hold. */
  decide(s: Session, id: string, d: z.infer<typeof DECIDE>, ip: string): Promise<{ sanction?: string }> {
    return this.db.q.transaction().execute(async (q) => {
      await may(q, s, 'moderation.decide');
      // the account first, as a report and a removal do: a removal under way must not miss the sanction made here
      await q
        .selectFrom('iam.account as a')
        .select('a.id')
        .where('a.id', '=', (e) =>
          e.selectFrom('social.moderation_case').select('target_account_id').where('id', '=', id),
        )
        .forNoKeyUpdate()
        .execute();
      // only one of two moderators deciding at once gets the row
      const c = await q
        .updateTable('social.moderation_case')
        .set({ state: d.sanction ? 'decided' : 'closed', assignee_id: s.account })
        .where('id', '=', id)
        .where('state', 'in', OPEN)
        .returning('target_account_id as target')
        .executeTakeFirst();
      if (!c?.target) throw new ConflictException('no such open case');
      if (c.target === s.account) throw new ForbiddenException('a case about you is for somebody else');
      if (await this.reported(q, s.account, c.target, id))
        throw new ForbiddenException('a player you reported is for somebody else');
      // reports about this player wait for the account's lock, so none comes in from here on. A newer one stops a
      // "no breach": nobody has read it. A sanction stands on what was read and the rest gets a case of its own, so
      // that no stream of reports holds a decision back.
      const known = await q
        .selectFrom('social.report')
        .select('id')
        .where('id', '=', d.seen)
        .where('case_id', '=', id)
        .executeTakeFirst();
      if (!known || (!d.sanction && d.seen !== (await this.latest(q, id))))
        throw new ConflictException('a newer report');
      const moved = await this.carryOver(q, id, c.target, d.seen);
      let sanction: string | undefined;
      if (d.sanction) {
        const { kind, reason, hours } = d.sanction;
        const until = hours === undefined ? sql`null` : sql`now() + make_interval(hours => ${hours})`;
        const made = await q
          .insertInto('social.sanction')
          .values({
            account_id: c.target,
            case_id: id,
            kind,
            reason: JSON.stringify({ uz: reason }),
            active: sql<string>`tstzrange(now(), ${until})`,
            issued_by: s.account,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        sanction = made.id;
        await this.tellGame(q, c.target);
      }
      const after = { ...d.sanction, sanction, seen: d.seen, moved };
      await this.audit(q, s, 'moderation.decide', 'moderation_case', id, after, ip);
      return { sanction };
    });
  }

  /** Sanctions under appeal, with what they were given for. One's own is not listed. */
  async appeals(s: Session, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    const caseMade = sql`coalesce((select m.created_at from social.moderation_case m where m.id = s.case_id), s.created_at)`;
    const list = await this.db.q
      .selectFrom('social.appeal as a')
      .innerJoin('social.sanction as s', 's.id', 'a.sanction_id')
      .innerJoin('iam.account as c', 'c.id', 's.account_id')
      .innerJoin('iam.profile as p', 'p.account_id', 'c.id')
      .select([
        'a.id',
        'a.body',
        'a.created_at as at',
        's.kind',
        's.reason',
        's.case_id as case',
        codeIn(sql`coalesce(s.case_id, s.id)`, caseMade, 'c.id', 'c.public_code').as('player'),
        nameOf('c.id', 'p.display_name', caseMade).as('name'),
        // not theirs to judge: they gave the sanction, or reported the player
        sql<boolean>`s.issued_by is not distinct from ${s.account}
          or ${reportedBy(s.account, sql.ref('s.account_id'), sql.ref('s.case_id'))}`.as('own'),
        // `reports` holds the first of these
        sql<number>`(select count(*)::int from social.report r where r.case_id = s.case_id)`.as('total'),
      ])
      .where('a.state', '=', 'pending')
      .where('s.account_id', '<>', s.account)
      .orderBy('a.created_at')
      .limit(100)
      .execute();
    const cases = list.flatMap((a) => (a.case ? [a.case] : []));
    await this.audit(this.db.q, s, 'moderation.list', 'appeal', null, { cases }, ip);
    return Promise.all(list.map(async (a) => ({ ...a, reports: a.case ? await this.reports(a.case, SHOWN) : [] })));
  }

  decideAppeal(s: Session, id: string, state: 'upheld' | 'overturned', ip: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      await may(q, s, 'moderation.decide');
      const sanction = await q
        .selectFrom('social.sanction as s')
        .innerJoin('social.appeal as a', 'a.sanction_id', 's.id')
        .select(['s.id', 's.account_id', 's.case_id', 's.issued_by'])
        .where('a.id', '=', id)
        .forNoKeyUpdate('s')
        .executeTakeFirst();
      if (sanction?.account_id === s.account) throw new ForbiddenException('your own appeal is for somebody else');
      if (sanction?.issued_by === s.account) throw new ForbiddenException('a sanction you gave is for somebody else');
      if (sanction && (await this.reported(q, s.account, sanction.account_id, sanction.case_id)))
        throw new ForbiddenException('a player you reported is for somebody else');
      const a = await q
        .updateTable('social.appeal')
        .set({ state, decided_by: s.account, decided_at: sql<Date>`now()` })
        .where('id', '=', id)
        .where('state', '=', 'pending')
        .returning('id')
        .executeTakeFirst();
      if (!sanction || !a) throw new ConflictException('no such pending appeal');
      if (state === 'overturned') await this.revoke(q, sanction.id);
      if (sanction.case_id) await this.close(q, sanction.case_id);
      await this.audit(q, s, 'moderation.appeal', 'appeal', id, { state }, ip);
    });
  }

  /** A sanction taken back by any moderator, not only through the player's appeal. */
  lift(s: Session, id: string, reason: string, ip: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      await may(q, s, 'moderation.decide');
      const found = await q
        .selectFrom('social.sanction')
        .select(['account_id', 'case_id'])
        .select(sql<boolean>`revoked_at is null and (upper_inf(active) or upper(active) > now())`.as('holds'))
        .where('id', '=', id)
        .forNoKeyUpdate()
        .executeTakeFirst();
      if (!found) throw new NotFoundException('no such sanction');
      if (found.account_id === s.account) throw new ForbiddenException('a sanction on you is for somebody else');
      if (!found.holds) throw new ConflictException('already lifted');
      await this.revoke(q, id);
      const answered = await q
        .updateTable('social.appeal')
        .set({ state: 'overturned', decided_by: s.account, decided_at: sql<Date>`now()` })
        .where('sanction_id', '=', id)
        .where('state', '=', 'pending')
        .returning('id')
        .executeTakeFirst();
      if (answered && found.case_id) await this.close(q, found.case_id);
      await this.audit(q, s, 'moderation.lift', 'sanction', id, { reason }, ip);
    });
  }

  private async revoke(q: Kysely<Tables>, sanction: string): Promise<void> {
    const of = await q
      .updateTable('social.sanction')
      .set({ revoked_at: new Date() })
      .where('id', '=', sanction)
      .returning('account_id')
      .executeTakeFirstOrThrow();
    await this.tellGame(q, of.account_id);
  }

  private close(q: Kysely<Tables>, id: string) {
    return q.updateTable('social.moderation_case').set({ state: 'closed' }).where('id', '=', id).execute();
  }
}

/** Whether the sanction `s`, with its latest appeal `a`, may be appealed now. */
const mayAppeal = sql<boolean>`s.revoked_at is null and (a.id is null or (s.kind = 'permanent_ban' and a.round = 1
  and a.state = 'upheld' and coalesce(a.decided_at, a.updated_at) < now() - make_interval(days => ${SECOND_APPEAL_DAYS})))`;

const TEN_MINUTES = 600_000;

@Controller()
@UseGuards(SessionGuard)
export class ModerationController {
  private readonly reports = new Limit(Number(process.env.API_REPORT_LIMIT ?? 10), TEN_MINUTES);
  /** Guest accounts are cheap: the network is limited as well, and the /48 one subscriber can hold. */
  private readonly from = new Limit(6 * Number(process.env.API_REPORT_LIMIT ?? 10), TEN_MINUTES);
  private readonly wide = new Limit(20 * Number(process.env.API_REPORT_LIMIT ?? 10), TEN_MINUTES);
  constructor(private readonly moderation: Moderation) {}

  @Post('reports')
  report(@Current() s: Session, @Body({ schema: REPORT }) body: z.infer<typeof REPORT>, @Req() req: FastifyRequest) {
    if (!this.reports.take(s.account) || !this.from.take(network(req.ip)) || !this.wide.take(network(req.ip, 48)))
      throw new HttpException('too many reports', 429);
    return this.moderation.report(s, body, req.ip);
  }

  @Get('blocks')
  @Header('Cache-Control', 'no-store')
  blocks(@Current() s: Session) {
    return this.moderation.blocks(s);
  }

  @Post('blocks/:code')
  @HttpCode(204)
  block(@Current() s: Session, @Param('code') code: string) {
    return this.moderation.block(s, code);
  }

  @Delete('blocks/:code')
  @HttpCode(204)
  unblock(@Current() s: Session, @Param('code') code: string) {
    return this.moderation.unblock(s, code);
  }

  @Get('me/sanctions')
  @Header('Cache-Control', 'no-store')
  sanctions(@Current() s: Session) {
    return this.moderation.sanctions(s);
  }

  @Post('me/sanctions/:id/appeal')
  appeal(
    @Current() s: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: APPEAL }) body: z.infer<typeof APPEAL>,
  ) {
    return this.moderation.appeal(s, id, body.body);
  }

  @Get('mod/cases')
  @Header('Cache-Control', 'no-store')
  async cases(
    @Current() s: Session,
    @Query('state', { schema: CASES }) state: string,
    @Query('page', { schema: PAGE }) page: number,
    @Query('kind', { schema: KIND }) kind: keyof typeof PRIORITY | undefined,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const { list, total, waiting } = await this.moderation.cases(s, state, page, kind, req.ip);
    res.header('X-Total-Count', total);
    if (waiting)
      res.header('X-Oldest-Unread-Since', waiting.since.toISOString()).header('X-Oldest-Unread-Kind', waiting.kind);
    return list;
  }

  @Get('mod/cases/:id')
  @Header('Cache-Control', 'no-store')
  one(@Current() s: Session, @Param('id', ParseUUIDPipe) id: string, @Req() req: FastifyRequest) {
    return this.moderation.one(s, id, req.ip);
  }

  @Post('mod/cases/:id')
  @HttpCode(200)
  decide(
    @Current() s: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: DECIDE }) body: z.infer<typeof DECIDE>,
    @Req() req: FastifyRequest,
  ) {
    return this.moderation.decide(s, id, body, req.ip);
  }

  @Post('mod/sanctions/:id/lift')
  @HttpCode(204)
  lift(
    @Current() s: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: LIFT }) body: z.infer<typeof LIFT>,
    @Req() req: FastifyRequest,
  ) {
    return this.moderation.lift(s, id, body.reason, req.ip);
  }

  @Get('mod/appeals')
  @Header('Cache-Control', 'no-store')
  appeals(@Current() s: Session, @Req() req: FastifyRequest) {
    return this.moderation.appeals(s, req.ip);
  }

  @Post('mod/appeals/:id')
  @HttpCode(204)
  decideAppeal(
    @Current() s: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: OUTCOME }) body: z.infer<typeof OUTCOME>,
    @Req() req: FastifyRequest,
  ) {
    return this.moderation.decideAppeal(s, id, body.state, req.ip);
  }
}
