// What the staff's panel asks beside the reports. Under /staff, which the proxy never serves to the public (Caddyfile).
import { statfs } from 'node:fs/promises';
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';
import { Controller, Get, Header, HttpException, Query, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { Current, may, type Session, SessionGuard } from './auth.ts';
import { Db } from './db.ts';
import { Limit } from './limit.ts';
import { Moderation } from './moderation.ts';

const FIND = z.union([
  z.strictObject({ code: z.string().min(1).max(100) }),
  // PostgreSQL keeps no zero byte in a text
  z.strictObject({
    name: z
      .string()
      .min(1)
      .max(100)
      .refine((s) => !s.includes('\0')),
  }),
]);

@Controller('staff')
@UseGuards(SessionGuard)
export class StaffController {
  /** Names are a word and four digits: without this "by exact name" would be a list of everybody. Misses count. */
  private readonly looks = new Limit(30, 600_000);
  /** Measuring the database reads its files: once in five seconds, however often it is asked. */
  private size = { at: 0, bytes: Promise.resolve(0) };
  constructor(
    private readonly moderation: Moderation,
    private readonly db: Db,
  ) {}

  @Get('players')
  @Header('Cache-Control', 'no-store')
  players(@Current() s: Session, @Query({ schema: FIND }) by: z.infer<typeof FIND>, @Req() req: FastifyRequest) {
    if (!this.looks.take(s.account)) throw new HttpException('too many searches', 429);
    return this.moderation.cards(s, by, req.ip);
  }

  /** The machine under the servers, in bytes; `load` is the processor's over 1, 5 and 15 minutes, of `cores`. */
  @Get('server')
  @Header('Cache-Control', 'no-store')
  async server(@Current() s: Session) {
    await may(this.db.q, s, 'moderation.read');
    const disk = await statfs('/');
    if (Date.now() - this.size.at >= 5000)
      this.size = {
        at: Date.now(),
        bytes: sql<{ bytes: string }>`select pg_database_size(current_database()) as bytes`
          .execute(this.db.q)
          .then((r) => Number(r.rows[0]!.bytes)),
      };
    return {
      cores: availableParallelism(),
      load: loadavg(),
      memory: { total: totalmem(), free: freemem() },
      disk: { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize },
      database: await this.size.bytes,
    };
  }
}
