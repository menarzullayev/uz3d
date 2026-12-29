// The times of race tracks, kept: each racer's best of all time and of the week, with the path it was driven on.
import { toLonLat } from '@uz3d/core';
import pg from 'pg';
import { isAccount } from '../save/saves.ts';
import type { Finish, Track } from './index.ts';

export function raceStore(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  pool.on('error', (e) => console.error('race database:', e.message));
  /** By code: asked once a run of the server. */
  const ids = new Map<string, string>();

  // a course that changes is given a new code: its old times are not comparable
  async function trackId(t: Track) {
    const known = ids.get(t.code);
    if (known) return known;
    const path = { type: 'LineString', coordinates: t.gates.map((g) => [...Object.values(toLonLat(g.x, g.z)), g.y]) };
    // of one lap: a circuit comes back to its start
    const way = t.kind === 'circuit' ? [...t.gates, t.gates[0]!] : t.gates;
    const length = way.slice(1).reduce((m, g, i) => m + Math.hypot(g.x - way[i]!.x, g.z - way[i]!.z), 0);
    const { rows } = await pool.query(
      `insert into game.race_track (code, name, kind, path, length_m)
       values ($1, jsonb_build_object('uz', $1::text), $2, st_geomfromgeojson($3), $4)
       on conflict (code) do update set kind = excluded.kind, path = excluded.path, length_m = excluded.length_m
       returning id`,
      [t.code, t.kind, JSON.stringify(path), length.toFixed(2)],
    );
    ids.set(t.code, rows[0].id);
    return rows[0].id as string;
  }

  return {
    /** Whether this finish is the racer's best of all time, or else of the week; nothing is kept without an account. */
    async keep(track: Track, finish: Finish, ghost: string): Promise<'all' | 'week' | undefined> {
      if (!isAccount(finish.player)) return;
      const { rows } = await pool.query(
        `insert into game.best_time (track_id, player_id, period, time_ms, ghost)
         select $1, p.id, w.period, $3, $4 from game.player p,
           unnest(array['all', 'w:' || to_char(date_trunc('week', now() at time zone 'Asia/Tashkent'), 'YYYY-MM-DD')]) as w(period)
         where p.account_id = $2
         on conflict (track_id, player_id, period)
           do update set time_ms = excluded.time_ms, ghost = excluded.ghost, updated_at = now()
           where best_time.time_ms > excluded.time_ms
         returning period`,
        [await trackId(track), finish.player, finish.ms, ghost],
      );
      if (rows.some((r) => r.period === 'all')) return 'all';
      return rows.length ? 'week' : undefined;
    },
    /**
     * Puts down this week's track, one of `tracks` in turn, once: the first server of the week decides. Then pays the
     * weeks that are over (db/logic.sql, `pay_week_race`: once each, however often it is asked).
     */
    async week(tracks: Track[]): Promise<void> {
      const ids: string[] = [];
      for (const t of tracks) ids.push(await trackId(t));
      await pool.query(
        `insert into game.week_race (week, track_id)
         select w, ($1::uuid[])[1 + (w - date '1970-01-05') / 7 % cardinality($1::uuid[])]
         from (select date_trunc('week', now() at time zone 'Asia/Tashkent')::date as w) x
         on conflict (week) do nothing`,
        [ids],
      );
      // shortcut: a winner who is in the game sees the money on the next entry; tell the rules when players ask.
      await pool.query(
        `select game.pay_week_race(week) from game.week_race
         where paid_at is null and week + 8 <= (now() at time zone 'Asia/Tashkent')::date`,
      );
    },
    end: () => pool.end(),
  };
}
