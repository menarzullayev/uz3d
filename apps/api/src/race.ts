// The ranking of the race tracks and the ghosts of the best runs. The game server writes them; here they are read.
import { Controller, Get, Header, HttpException, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import { Current, type Session, SessionGuard, today } from './auth.ts';
import { Db } from './db.ts';
import { Limit } from './limit.ts';

const TRACK = z
  .string()
  .min(1)
  .max(40)
  .refine((s) => !s.includes('\0'));
const PERIOD = z.enum(['week', 'all']).default('all');
const WHO = z.enum(['record', 'me']).default('record');
/** The `period` of this week's best times: the Monday of the week in Tashkent. */
export const WEEK = sql<string>`'w:' || to_char(date_trunc('week', now() at time zone 'Asia/Tashkent'), 'YYYY-MM-DD')`;
/** Who is banned or suspended is not in the ranking while it lasts. */
const unbanned = sql<boolean>`a.state in ('guest', 'active') and not exists (select from social.sanction s
  where s.account_id = a.id and s.revoked_at is null and s.kind in ('suspension', 'permanent_ban') and s.active @> now())`;
/**
 * Who others may see: a grown-up who has signed in, and nobody else. A guest or a teenager with no name but an exact
 * time would be known again by it on every visit; a free account could fill the ranking.
 */
const shown = sql<boolean>`exists (select from iam.identity i where i.account_id = a.id)
  and (a.age_mode = 'adult' or extract(year from age(${today}, a.birth_date)) >= 18)`;
/** Neither of the two has blocked the other: the game hides their names from each other, so the ranking does too. */
const apart = (me: string) => sql<boolean>`not exists (select from iam.block k
  where (k.account_id = a.id and k.blocked_id = ${me}) or (k.account_id = ${me} and k.blocked_id = a.id))`;

@Controller('race')
@UseGuards(SessionGuard)
export class RaceController {
  private readonly asked = new Limit(Number(process.env.API_RACE_LIMIT ?? 120), 600_000);
  constructor(private readonly db: Db) {}

  private times(track: string, period: RawBuilder<string> | string) {
    return this.db.q
      .selectFrom('game.best_time as b')
      .innerJoin('game.race_track as t', 't.id', 'b.track_id')
      .innerJoin('game.player as g', 'g.id', 'b.player_id')
      .innerJoin('iam.account as a', 'a.id', 'g.account_id')
      .leftJoin('iam.profile as pr', 'pr.account_id', 'a.id')
      .where('t.code', '=', track)
      .where('b.period', '=', period)
      .where(unbanned);
  }

  private read<T>(schema: z.ZodType<T>, value: unknown, account: string): T {
    if (!this.asked.take(account)) throw new HttpException('too many requests', 429);
    const read = schema.safeParse(value);
    if (!read.success) throw new HttpException('not understood', 400);
    return read.data;
  }

  /**
   * The race of the week: its track, when it ends and what the ten fastest get, and who was fastest the week before.
   * This week's ranking is the track's own, `:track/top?period=week`.
   */
  @Get('week')
  @Header('Cache-Control', 'no-store')
  async week(@Current() s: Session) {
    this.read(z.object({}), {}, s.account);
    const monday = sql`date_trunc('week', now() at time zone 'Asia/Tashkent')::date`;
    const { rows } = await sql<{ track: string; monday: string; ago: number; prizes: number[] }>`
      select t.code as track, to_char(w.week, 'YYYY-MM-DD') as monday, (${monday} - w.week) / 7 as ago,
        game.week_race_prizes() as prizes
      from game.week_race w join game.race_track t on t.id = w.track_id
      where w.week >= ${monday} - 7`.execute(this.db.q);
    const now = rows.find((r) => r.ago === 0);
    const before = rows.find((r) => r.ago === 1);
    return {
      // Tashkent is UTC+5 all year
      ...(now && {
        track: now.track,
        ends: Date.parse(`${now.monday}T00:00:00+05:00`) + 7 * 86_400_000,
        prizes: now.prizes,
      }),
      ...(before && {
        last: {
          track: before.track,
          // as the payment asks (db/logic.sql, pay_week_race)
          list: await this.times(before.track, `w:${before.monday}`)
            .where(sql<boolean>`g.level >= game.week_race_level()`)
            .where(shown)
            .where(apart(s.account))
            .select(['pr.display_name as name', 'b.time_ms as ms'])
            .orderBy('b.time_ms')
            .orderBy('b.updated_at')
            .limit(before.prizes.length)
            .execute(),
        },
      }),
    };
  }

  @Get(':track/top')
  @Header('Cache-Control', 'no-store')
  async top(@Current() s: Session, @Param('track') track: string, @Query('period') period?: string) {
    const q = this.read(z.object({ track: TRACK, period: PERIOD }), { track, period }, s.account);
    const of = q.period === 'all' ? 'all' : WEEK;
    const list = await this.times(q.track, of)
      .where(shown)
      .where(apart(s.account))
      .select(['pr.display_name as name', 'b.time_ms as ms'])
      .orderBy('b.time_ms')
      .orderBy('b.updated_at')
      .limit(20)
      .execute();
    const mine = await this.times(q.track, of)
      .select('b.time_ms as ms')
      .where('a.id', '=', s.account)
      .executeTakeFirst();
    if (!mine) return { list };
    const ahead = await this.times(q.track, of)
      .where(shown)
      // as in the list: a place with nobody to be seen ahead would tell that somebody has blocked one
      .where(apart(s.account))
      .select(sql<string>`count(*)`.as('n'))
      .where('b.time_ms', '<', mine.ms)
      .executeTakeFirstOrThrow();
    return { list, me: { place: Number(ahead.n) + 1, ms: mine.ms } };
  }

  @Get(':track/ghost')
  @Header('Cache-Control', 'no-store')
  async ghost(@Current() s: Session, @Param('track') track: string, @Query('who') who?: string) {
    const q = this.read(z.object({ track: TRACK, who: WHO }), { track, who }, s.account);
    let found = this.times(q.track, 'all')
      .select(['b.time_ms as ms', 'b.ghost as data'])
      .where('b.ghost', 'is not', null)
      .orderBy('b.time_ms')
      .orderBy('b.updated_at')
      .limit(1);
    found = q.who === 'me' ? found.where('a.id', '=', s.account) : found.where(shown).where(apart(s.account));
    const ghost = await found.executeTakeFirst();
    if (!ghost) throw new NotFoundException('no ghost yet');
    return { ms: ghost.ms, hz: 5, data: ghost.data };
  }
}
