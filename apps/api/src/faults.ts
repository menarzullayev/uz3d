// Faults from players' own devices (QA-12) and the frames they reached. Whoever reaches the site can send anything
// here: every field has a shape, the free ones are cleaned again, and an address may send only so much. No account is
// asked for, no address is written, nothing goes to the audit log. The privacy sweep removes it all after 30 days.
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, HttpCode, HttpException, Post, Req } from '@nestjs/common';
import { FAULT, scrub } from '@uz3d/core/faults';
import { network } from '@uz3d/game/network';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { ownPage } from './auth.ts';
import { Db } from './db.ts';
import { Limit } from './limit.ts';

/** This many faults are kept, the most met ones, and of one fault only the newest few devices are kept. */
const KEPT = 2000;
const SAMPLES = 3;

const name = (most: number) =>
  z
    .string()
    .max(most)
    .regex(/^[\w .?-]*$/);
const FACTS = { release: name(FAULT.release), device: name(FAULT.device), tier: z.enum(['low', 'mid', 'high', '?']) };
const FAULT_BODY = z.strictObject({
  ...FACTS,
  message: z.string().min(1).max(FAULT.message),
  stack: z.string().max(FAULT.stack),
  city: name(FAULT.city),
  steps: z.array(z.string().max(FAULT.step)).max(FAULT.steps),
});
const REPORT_BODY = z.strictObject({
  ...FACTS,
  city: name(FAULT.city),
  steps: z.array(z.string().max(FAULT.step)).max(FAULT.steps),
  text: z.string().trim().min(1).max(FAULT.words),
  /** Blocks, hurts, annoys. */
  level: z.int().min(1).max(3),
  /** A JPEG in base64. */
  picture: z
    .base64()
    .max(Math.ceil(FAULT.picture / 3) * 4)
    .startsWith('/9j/')
    .optional(),
});
const fps = z.number().min(0).max(1000);
const FRAMES_BODY = z.strictObject({ ...FACTS, fps50: fps, fps5: fps, loadMs: z.int().min(0).max(3_600_000) });

/** The same message at the same place of the same file, in whatever build and at whatever number. */
function fingerprint(message: string, stack: string): string {
  const frame = stack.split('\n').find((line) => /:\d+:\d+/.test(line)) ?? '';
  const place = frame
    .trim()
    .replace(/[a-z]+:\/\/[^/\s)]+/i, '')
    .replace(/-[\w-]{8}(?=\.m?js)/, '')
    .replace(/:\d+:\d+/, '');
  return createHash('sha256')
    .update(`${message.replace(/\d+/g, '#')}\n${place}`)
    .digest('hex')
    .slice(0, 32);
}

@Controller('faults')
export class FaultsController {
  private readonly from = new Limit(Number(process.env.API_FAULT_LIMIT ?? 20), 600_000);
  /** One IPv6 /48 takes at most a third of an hour's share. */
  private readonly wide = new Limit(200, 3_600_000);
  private readonly all = new Limit(600, 3_600_000);
  private readonly writers = new Limit(6, 600_000);
  private readonly writersWide = new Limit(30, 3_600_000);
  private readonly written = new Limit(200, 86_400_000);
  constructor(private readonly db: Db) {}

  /** Each kind has its own share of the hour: a flood of one does not shut out the others. */
  private allow(req: FastifyRequest, kind: 'fault' | 'frames' | 'report') {
    ownPage(req);
    // a report carries a picture: far fewer of them, which also bounds what they take on the disk (some 25 MB a day)
    const [address, wide, all] =
      kind === 'report' ? [this.writers, this.writersWide, this.written] : [this.from, this.wide, this.all];
    const taken = address.take(network(req.ip)) && wide.take(`${kind} ${network(req.ip, 48)}`) && all.take(kind);
    if (!taken) throw new HttpException('too many reports', 429);
  }

  @Post()
  @HttpCode(204)
  async fault(@Body({ schema: FAULT_BODY }) body: z.infer<typeof FAULT_BODY>, @Req() req: FastifyRequest) {
    this.allow(req, 'fault');
    const message = scrub(body.message, FAULT.message).replace(/\s+/g, ' ');
    const stack = scrub(body.stack, FAULT.stack).split('\n').slice(0, FAULT.lines).join('\n');
    const print = fingerprint(message, stack);
    // room for a new one: the least met, longest ago, goes, so that a flood of made-up ones cannot shut out real ones
    await sql`
      with old as (select id from ops.client_error
          where not exists (select from ops.client_error where fingerprint = ${print})
          order by occurrences desc, last_seen_at desc offset ${KEPT - 1}),
        samples as (delete from ops.client_error_sample where error_id in (select id from old))
      delete from ops.client_error where id in (select id from old)`.execute(this.db.q);
    const { rows } = await sql<{ id: string }>`
      insert into ops.client_error as e
        (fingerprint, message, first_release, last_release, occurrences, sessions, last_seen_at)
      values (${print}, ${message}, ${body.release}, ${body.release}, 1, 1, now())
      on conflict (fingerprint) do update set occurrences = e.occurrences + 1, sessions = e.sessions + 1,
        last_release = excluded.last_release, last_seen_at = now(), updated_at = now()
      returning id`.execute(this.db.q);
    const [{ id }] = rows;
    const context = JSON.stringify({
      release: body.release,
      city: body.city,
      tier: body.tier,
      steps: body.steps.map((step) => scrub(step, FAULT.step)),
    });
    await sql`insert into ops.client_error_sample (error_id, device, context, stack)
      values (${id}, ${body.device}, ${context}, ${stack})`.execute(this.db.q);
    // the newest: an older one names files of a build that may be gone
    await sql`delete from ops.client_error_sample where error_id = ${id} and id not in
      (select id from ops.client_error_sample where error_id = ${id} order by id desc limit ${SAMPLES})`.execute(
      this.db.q,
    );
  }

  /** A tester's own words. No account: a report must get through when signing in is what broke. */
  @Post('report')
  @HttpCode(204)
  async report(@Body({ schema: REPORT_BODY }) body: z.infer<typeof REPORT_BODY>, @Req() req: FastifyRequest) {
    this.allow(req, 'report');
    const picture = body.picture ? Buffer.from(body.picture, 'base64') : null;
    if (picture && picture.length > FAULT.picture) throw new HttpException('too large', 413);
    // a JPEG ends as one too: what only begins like a picture is not written to a tester's folder
    if (picture && picture.readUInt16BE(picture.length - 2) !== 0xffd9) throw new BadRequestException('not a JPEG');
    const text = scrub(body.text, FAULT.words, true);
    const facts = JSON.stringify({
      release: body.release,
      city: body.city,
      tier: body.tier,
      device: body.device,
      steps: body.steps.map((step) => scrub(step, FAULT.step)),
    });
    // one statement: a ticket is never left without its words
    await sql`
      with ticket as (insert into ops.support_ticket (topic, title, priority)
          values ('bug', ${text.replace(/\s+/g, ' ').slice(0, 80)}, ${body.level}) returning id),
        words as (insert into ops.support_message (ticket_id, body, picture)
          select id, ${text}, ${picture}::bytea from ticket)
      insert into ops.support_message (ticket_id, body, is_internal) select id, ${facts}, true from ticket`.execute(
      this.db.q,
    );
  }

  @Post('frames')
  @HttpCode(204)
  async frames(@Body({ schema: FRAMES_BODY }) body: z.infer<typeof FRAMES_BODY>, @Req() req: FastifyRequest) {
    this.allow(req, 'frames');
    await this.db.q
      .insertInto('ops.perf_sample')
      .values({
        // no tab and no account is followed: every row stands for itself
        session_hash: randomUUID(),
        at: new Date(),
        quality_code: body.tier,
        fps_p50: body.fps50,
        fps_p5: body.fps5,
        load_ms: body.loadMs,
        device: body.device,
        release: body.release,
      })
      .execute();
  }
}
