import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { type DB, SCHEMA } from './db.gen.ts';

/** Generated from the database: `pnpm --filter @uz3d/api db:types`. */
export type Tables = DB;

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
  /** The database answers and has every migration this code was built for. Being ahead is fine during a rollout. */
  async alive(): Promise<boolean> {
    try {
      const r = await this.q
        .selectFrom('schema_migration')
        .select(({ fn }) => fn.max('version').as('version'))
        .executeTakeFirst();
      return (r?.version ?? '') >= SCHEMA;
    } catch {
      return false;
    }
  }
  onApplicationShutdown() {
    return this.q.destroy();
  }
}
