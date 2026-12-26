import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

/** Table types are generated from the database by the server team (kysely-codegen). */
// biome-ignore lint/suspicious/noEmptyInterface: filled when the first query needs it
export interface Tables {}

@Injectable()
export class Db implements OnApplicationShutdown {
  readonly q: Kysely<Tables>;
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    this.q = new Kysely<Tables>({
      dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 3000 }) }),
    });
  }
  async alive(): Promise<boolean> {
    try {
      await sql`select 1`.execute(this.q);
      return true;
    } catch {
      return false;
    }
  }
  onApplicationShutdown() {
    return this.q.destroy();
  }
}
