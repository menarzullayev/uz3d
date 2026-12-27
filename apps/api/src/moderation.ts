// Reports, blocks, sanctions and appeals against them, and what a moderator does with all of it. Nothing is filtered
// automatically: people read the reports.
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
  UseGuards,
} from '@nestjs/common';
import { network } from '@uz3d/game/network';
import type { FastifyRequest } from 'fastify';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { Auth, activeSanction, Current, may, type Session, SessionGuard } from './auth.ts';
import { Db, type Tables } from './db.ts';
import { CODE_DAYS, SEALED } from './guest-code.ts';
import { Limit } from './limit.ts';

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
/** Words about a danger have a cap of their own, over all players: none of them may be lost behind the others. */
const MOST_DANGERS = 20;
const DANGERS: string[] = Object.entries(PRIORITY).flatMap(([category, p]) => (p === 1 ? [category] : []));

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
  sanction: z
    .strictObject({ kind: z.enum(KINDS), reason: words(1000), hours: z.int().min(1).max(8760).optional() })
    .refine((s) => TIMED.includes(s.kind) === (s.hours !== undefined), 'hours are for the sanctions that end')
    .optional(),
});
const OUTCOME = z.strictObject({ state: z.enum(['upheld', 'overturned']) });
const CASES = z.enum(['open', 'assigned', 'decided', 'appealed', 'closed']).default('open');
const PAGE = z.coerce.number().int().min(0).max(100_000).default(0);
const PER_PAGE = 100;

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
   * All reports about one player meet in one open case. Every one is answered alike, whether it joined the case or not:
   * an answer that differed would tell that two codes are one person. The same words by the same code are kept once,
   * with a count, so what the reporter's own data shows follows from what they sent and from nothing else.
   */
  report(s: Session, r: z.infer<typeof REPORT>): Promise<void> {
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
          .set((e) => ({ ...joins, repeats: e('repeats', '+', 1) }))
          .where('id', '=', held.id)
          .execute();
      else
        await q
          .insertInto('social.report')
          .values({
            reporter_id: s.account,
            target_account_id: target,
            subject: r.subject,
            category: r.category,
            body: r.body ?? null,
            guest_code: code,
            // A copy for a new case reads, in the reporter's data, as the one they already made. Taken inside the
            // database: a Date would lose the microseconds.
            created_at: same[0] && sql<Date>`(select created_at from social.report where id = ${same[0].id})`,
            ...joins,
          })
          .execute();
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
  }

  sanctions(s: Session) {
    return this.db.q
      .selectFrom('social.sanction as s')
      .leftJoin('social.appeal as a', 'a.sanction_id', 's.id')
      .select([
        's.id',
        's.kind',
        's.reason',
        sql<Date>`lower(s.active)`.as('from'),
        sql<Date | null>`upper(s.active)`.as('until'),
        's.revoked_at as revokedAt',
        'a.state as appeal',
      ])
      .where('s.account_id', '=', s.account)
      .orderBy('s.created_at', 'desc')
      .limit(50)
      .execute();
  }

  /** One appeal for one sanction, by the one it was given to. */
  appeal(s: Session, sanction: string, body: string): Promise<{ id: string }> {
    return this.db.q.transaction().execute(async (q) => {
      const found = await q
        .selectFrom('social.sanction')
        .select('case_id')
        .where('id', '=', sanction)
        .where('account_id', '=', s.account)
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      if (!found) throw new NotFoundException('no such sanction');
      const made = await q
        .insertInto('social.appeal')
        .values({ sanction_id: sanction, body })
        .onConflict((c) => c.column('sanction_id').doNothing())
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

  async cases(s: Session, state: string, page: number, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    // looking is logged as well: these are other people's quarrels
    await this.audit(this.db.q, s, 'moderation.list', 'moderation_case', null, { state, page }, ip);
    return (
      this.db.q
        .selectFrom('social.moderation_case as c')
        .innerJoin('iam.account as a', 'a.id', 'c.target_account_id')
        .innerJoin('iam.profile as p', 'p.account_id', 'a.id')
        .select((e) => [
          'c.id',
          'c.priority',
          'c.state',
          'c.due_at as due',
          'a.public_code as player',
          'p.display_name as name',
          e
            .selectFrom('social.report')
            .select(({ fn }) => fn.countAll<string>().as('n'))
            .whereRef('case_id', '=', 'c.id')
            .as('reports'),
        ])
        .where('c.state', '=', state)
        .orderBy('c.priority')
        // guest accounts cost nothing: what somebody who signed in says comes first
        .orderBy(
          sql`exists (select 1 from social.report r join iam.account x on x.id = r.reporter_id
          where r.case_id = c.id and x.state <> 'guest')`,
          'desc',
        )
        .orderBy('c.due_at')
        .orderBy('c.id')
        .limit(PER_PAGE)
        .offset(page * PER_PAGE)
        .execute()
    );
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
        'a.public_code as player',
        'p.display_name as name',
      ])
      .where('c.id', '=', id)
      .executeTakeFirst();
    if (!found) throw new NotFoundException();
    const { target, ...shown } = found;
    const reports = await this.db.q
      .selectFrom('social.report as r')
      .innerJoin('iam.account as a', 'a.id', 'r.reporter_id')
      .select(['r.subject', 'r.category', 'r.body', 'r.counted_at as at', 'a.public_code as reporter'])
      .where('r.case_id', '=', id)
      // as in the queue: a crowd of guests must not push what a signed-in player said out of sight
      .orderBy(sql`a.state = 'guest'`)
      .orderBy('r.counted_at')
      .limit(200)
      .execute();
    const earlier = await this.sanctions({ id: s.id, account: target! });
    return { ...shown, reports, sanctions: earlier };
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
      }
      await this.audit(q, s, 'moderation.decide', 'moderation_case', id, { ...d.sanction, sanction }, ip);
      return { sanction };
    });
  }

  async appeals(s: Session, ip: string) {
    await may(this.db.q, s, 'moderation.read');
    await this.audit(this.db.q, s, 'moderation.list', 'appeal', null, {}, ip);
    return this.db.q
      .selectFrom('social.appeal as a')
      .innerJoin('social.sanction as s', 's.id', 'a.sanction_id')
      .innerJoin('iam.account as c', 'c.id', 's.account_id')
      .select([
        'a.id',
        'a.body',
        'a.created_at as at',
        's.kind',
        's.reason',
        's.case_id as case',
        'c.public_code as player',
      ])
      .where('a.state', '=', 'pending')
      .orderBy('a.created_at')
      .limit(100)
      .execute();
  }

  decideAppeal(s: Session, id: string, state: 'upheld' | 'overturned', ip: string): Promise<void> {
    return this.db.q.transaction().execute(async (q) => {
      await may(q, s, 'moderation.decide');
      const a = await q
        .updateTable('social.appeal')
        .set({ state, decided_by: s.account })
        .where('id', '=', id)
        .where('state', '=', 'pending')
        .returning('sanction_id')
        .executeTakeFirst();
      if (!a) throw new ConflictException('no such pending appeal');
      const sanction = await q
        .selectFrom('social.sanction')
        .select(['account_id', 'case_id'])
        .where('id', '=', a.sanction_id)
        .executeTakeFirstOrThrow();
      if (sanction.account_id === s.account) throw new ForbiddenException('your own appeal is for somebody else');
      if (state === 'overturned')
        await q
          .updateTable('social.sanction')
          .set({ revoked_at: new Date() })
          .where('id', '=', a.sanction_id)
          .execute();
      if (sanction.case_id)
        await q
          .updateTable('social.moderation_case')
          .set({ state: 'closed' })
          .where('id', '=', sanction.case_id)
          .execute();
      await this.audit(q, s, 'moderation.appeal', 'appeal', id, { state }, ip);
    });
  }
}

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
    return this.moderation.report(s, body);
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
  cases(
    @Current() s: Session,
    @Query('state', { schema: CASES }) state: string,
    @Query('page', { schema: PAGE }) page: number,
    @Req() req: FastifyRequest,
  ) {
    return this.moderation.cases(s, state, page, req.ip);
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
