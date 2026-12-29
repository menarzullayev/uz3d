// The database side of saving: what the play rules hand over (Change), what they are given back (Saved), and where
// everybody stood. Every write may be repeated, because the journal repeats it after a kill.
import { toLonLat, toWorld } from '@uz3d/core/geo';
import { type JobKind, TARIFF } from '@uz3d/core/rules/jobs';
import { isWorld } from '@uz3d/core/rules/ledger';
import { levelOf, tashkentDay } from '@uz3d/core/rules/level';
import type { Change, Saved } from '@uz3d/core/rules/play';
import type { Deed } from '@uz3d/core/rules/property';
import { BOX_TABLE, PAINT_CODES, PAINTS, type PaintCode } from '@uz3d/core/rules/shop';
import pg from 'pg';
import { openJournal } from './journal.ts';

export type Place = [x: number, y: number, z: number, yaw: number];
/** The day's tasks as the play rules keep them (core/rules/daily.ts `DailyState` and `Carried`). */
export interface Daily {
  day: number;
  mahalla: string;
  tasks: { slot: number; code: string; done: number; paid: boolean }[];
}
export interface DailyTotals {
  day: number;
  totals: Record<string, number>;
  players: Record<string, number>;
  closed: string[];
}
/** A Tashkent day number (`tashkentDay`) as the database's date. */
const DAY = (n: string) => `(date '1970-01-01' + ${n}::int)`;

/** `at` is when it happened: daily limits are counted by it, also when it is written later. */
type Entry = { at: number; change: Change };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A guest without a ticket has no account, and nothing of theirs is kept. */
export const isAccount = (id: string) => UUID.test(id);
const point = 'ST_SetSRID(ST_MakePoint';

/** Data the database will refuse every time. A duplicate key is not: the next try finds it and skips. */
const hopeless = (e: unknown) => {
  const code = String((e as { code?: unknown }).code);
  return (code.startsWith('22') || code.startsWith('23')) && code !== '23505';
};

/** Rejects after `ms`: the server waits five seconds for a hook, and a late answer would act on somebody who left. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let late: NodeJS.Timeout;
  const limit = new Promise<never>((_, no) => {
    late = setTimeout(() => no(new Error('the database is slow')), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(late));
}

/** An opening written without its payment (by the server of before, while a deploy) is tied to it when one fits one. */
const TIE_OPENINGS = `with fits as (
  select o.id as opening, e.id as entry,
    count(*) over (partition by o.id) as entries, count(*) over (partition by e.id) as openings
  from game.loot_opening o
  join game.wallet w on w.player_id = o.player_id
  join game.wallet_entry e on e.wallet_id = w.id and e.reason = 'loot_box' and e.created_at = o.created_at
  where o.wallet_entry_id is null and not exists (select from game.loot_opening x where x.wallet_entry_id = e.id))
update game.loot_opening o set wallet_entry_id = f.entry from fits f
where o.id = f.opening and f.entries = 1 and f.openings = 1`;

/**
 * shortcut: one game server for one database. Balances and owners live in its memory, so a second one could spend the
 * same money; the database then refuses, into `.failed`. Regions need shared state first.
 */
export async function openSaves(url: string, file: string) {
  const pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 3000, query_timeout: 10_000 });
  pool.on('error', (e) => console.error('database connection lost', e.message));
  const one = async (db: pg.Pool | pg.PoolClient, sql: string, values: unknown[]) =>
    (await db.query(sql, values)).rows[0];
  const playerOf = async (db: pg.PoolClient, account: string): Promise<string | undefined> =>
    // a removed account keeps its player row: what the journal still holds must not fill it again
    (
      await one(
        db,
        `select p.id from game.player p join iam.account a on a.id = p.account_id
         where p.account_id = $1 and a.state <> 'deleted'`,
        [account],
      )
    )?.id;

  /** What play's shop says of a box it opened, besides `at` and `price`. */
  type Drawn = { table: string; roll: number; pool: PaintCode[]; code: PaintCode };

  const itemOf = (db: pg.PoolClient, paint: PaintCode) =>
    db.query(
      `insert into game.item (code, name, kind) values ($1, jsonb_build_object('uz', $2::text), 'paint')
       on conflict (code) do nothing`,
      [`paint:${paint}`, paint],
    );

  const findOdds = async (db: pg.PoolClient, table: string): Promise<string | undefined> =>
    (
      await one(
        db,
        `select v.id from game.loot_box_version v join game.loot_box b on b.id = v.loot_box_id
         where b.code = 'paint_box' and v.table_hash = $1`,
        [table],
      )
    )?.id;

  /**
   * The published version of the odds named `table`. The table of the running rules is written the first time it is
   * asked for, which is at the start; any other name must be there already, its weights cannot be made up afterwards.
   */
  async function oddsVersion(db: pg.PoolClient, table: string): Promise<string | undefined> {
    const found = await findOdds(db, table);
    if (found || table !== BOX_TABLE) return found;
    await db.query(`select pg_advisory_xact_lock(hashtext('paint_box'))`);
    const meanwhile = await findOdds(db, table);
    if (meanwhile) return meanwhile;
    await db.query(
      `insert into game.loot_box (code, name, is_active) values ('paint_box', '{"uz":"Rang qutisi"}', true)
       on conflict (code) do nothing`,
    );
    const { id } = await one(
      db,
      `insert into game.loot_box_version (loot_box_id, version, table_hash)
       select b.id, 1 + (select coalesce(max(version), 0) from game.loot_box_version where loot_box_id = b.id), $1
       from game.loot_box b where b.code = 'paint_box' returning id`,
      [table],
    );
    for (const paint of PAINT_CODES) await itemOf(db, paint);
    // the chances must add up to exactly one, or the version is not published: the last takes what rounding left
    await db.query(
      `with w as (
         select t.code, t.n, t.weight, round(t.weight / sum(t.weight) over (), 8) as p, count(*) over () as last
         from unnest($2::text[], $3::numeric[]) with ordinality as t(code, weight, n))
       insert into game.loot_drop (box_version_id, item_id, weight, probability)
       select $1, i.id, w.weight, case when w.n = w.last then 1 - (select sum(o.p) from w o where o.n < o.last) else w.p end
       from w join game.item i on i.code = 'paint:' || w.code`,
      [id, PAINT_CODES, PAINT_CODES.map((code) => PAINTS[code].weight)],
    );
    await db.query('update game.loot_box_version set published_at = now() where id = $1', [id]);
    return id;
  }

  /** False: the name of today's table already holds other weights, so no box may be sold under it. */
  async function keepOdds(): Promise<boolean> {
    const db = await pool.connect();
    let broken: Error | undefined;
    try {
      await db.query('begin');
      const id = await oddsVersion(db, BOX_TABLE);
      const { rows } = await db.query<{ code: PaintCode; weight: number | null; p: number; out: boolean }>(
        `select substr(i.code, 7) as code, d.weight, d.probability::float8 as p, v.published_at is not null as out
         from game.loot_drop d join game.loot_box_version v on v.id = d.box_version_id
         left join game.item i on i.id = d.item_id where d.box_version_id = $1`,
        [id],
      );
      const all = PAINT_CODES.reduce((sum, code) => sum + PAINTS[code].weight, 0);
      // a version written before weights were kept is compared by its chances
      const same =
        rows.length === PAINT_CODES.length &&
        rows.every(
          (r) =>
            r.out &&
            (r.weight === null
              ? Math.abs(r.p - (PAINTS[r.code]?.weight ?? Number.NaN) / all) < 1e-7
              : r.weight === PAINTS[r.code]?.weight),
        );
      // where there are none only: a weight once written is never written over
      if (same && rows.some((r) => r.weight === null))
        await db.query(
          `update game.loot_drop d set weight = w.weight from unnest($2::text[], $3::int[]) as w(code, weight), game.item i
           where i.id = d.item_id and i.code = 'paint:' || w.code and d.box_version_id = $1 and d.weight is null`,
          [id, PAINT_CODES, PAINT_CODES.map((code) => PAINTS[code].weight)],
        );
      await db.query('commit');
      // housekeeping, on its own: the game is not kept waiting for it, and openings are found by their time meanwhile
      await db.query(TIE_OPENINGS).catch((e: Error) => {
        broken = e;
        console.error('openings not tied to their payments:', e.message);
      });
      return same;
    } catch (e) {
      // a connection that cannot even roll back goes, not back to the others with its transaction open
      await db.query('rollback').catch((r: Error) => (broken = r));
      throw e;
    } finally {
      db.release(broken);
    }
  }

  async function change(db: pg.PoolClient, stored: number, c: Change) {
    // A box by the moment the rules drew it, which its key holds too: two never share it, so `load` pairs them right.
    const at = c.opening?.at ?? stored;
    const player = await playerOf(db, c.player);
    if (!player) return; // the account has been deleted since
    // A change is one transaction: if one of its keys is there, all of it is, and a repeat must not touch what
    // has happened since, a building that has been sold on for one.
    const key = c.rows.find((r) => !isWorld(r.account))?.key;
    if (key && (await one(db, 'select 1 from game.wallet_entry where idempotency_key = $1', [key]))) return;
    if (c.xp && (await one(db, 'select 1 from game.xp_entry where idempotency_key = $1', [c.xp.key]))) return;
    await db.query(
      `insert into game.coin (code, name) values ('som', '{"uz":"so‘m","ru":"сум","en":"soum"}')
       on conflict (code) do nothing`,
    );
    for (const r of c.rows) {
      if (isWorld(r.account)) continue;
      const owner = r.account === c.player ? player : await playerOf(db, r.account);
      if (!owner) continue;
      await db.query(
        `insert into game.wallet (player_id, coin_id) select $1, id from game.coin where code = 'som'
         on conflict do nothing`,
        [owner],
      );
      // The key is looked for first: the balance trigger runs even for a row that `on conflict` would then skip.
      await db.query(
        `insert into game.wallet_entry (wallet_id, delta, balance_after, reason, reference_id, idempotency_key, created_at)
         select w.id, $2, 0, $3, $4, $5, to_timestamp($6::bigint / 1000.0)
         from game.wallet w join game.coin k on k.id = w.coin_id and k.code = 'som'
         where w.player_id = $1 and not exists (select from game.wallet_entry where idempotency_key = $5)`,
        [owner, r.delta, r.reason, r.ref && UUID.test(r.ref) ? r.ref : null, r.key, at],
      );
    }
    if (c.xp) {
      await db.query(
        `insert into game.xp_rule (code, name, amount) values ($1, jsonb_build_object('uz', $1::text), $2)
         on conflict (code) do nothing`,
        [c.xp.rule, c.xp.amount],
      );
      const added = await one(
        db,
        `insert into game.xp_entry (player_id, rule_id, amount, reference_id, idempotency_key, created_at)
         select $1, id, $3, $4, $5, to_timestamp($6::bigint / 1000.0) from game.xp_rule where code = $2
         on conflict (idempotency_key) do nothing returning amount`,
        [player, c.xp.rule, c.xp.amount, c.xp.ref && UUID.test(c.xp.ref) ? c.xp.ref : null, c.xp.key, at],
      );
      if (added) {
        const { xp } = await one(db, 'update game.player set xp = xp + $2 where id = $1 returning xp', [
          player,
          c.xp.amount,
        ]);
        await db.query('update game.player set level = $2 where id = $1', [player, levelOf(Number(xp))]);
      }
    }
    if (c.job) {
      const from = toLonLat(...c.job.pickup);
      const to = toLonLat(...c.job.dropoff);
      await db.query(
        `insert into game.job_order (id, player_id, kind, pickup, dropoff, route_m, fare, state, rating, tip, finished_at)
         values ($1, $2, $3, ${point}($4, $5, 0), 4326), ${point}($6, $7, 0), 4326), $8, $9, $10::text, $11, $12,
                 case when $10::text in ('done', 'failed', 'cancelled') then to_timestamp($13::bigint / 1000.0) end)
         on conflict (id) do update set state = excluded.state, fare = excluded.fare, rating = excluded.rating,
           tip = excluded.tip, finished_at = excluded.finished_at`,
        [
          ...[c.job.id, player, c.job.kind, from.lon, from.lat, to.lon, to.lat],
          ...[Math.round(c.job.routeM), c.job.fare, c.job.state, c.job.rating ?? null, c.job.tip ?? 0, at],
        ],
      );
    }
    for (const [column, code] of [
      ['found_at', c.found],
      ['photo_at', c.photo],
    ] as const) {
      if (code)
        await db.query(
          `insert into game.player_place as p (player_id, code, ${column}) values ($1, $2, to_timestamp($3::bigint / 1000.0))
           on conflict (player_id, code) do update set ${column} = coalesce(p.${column}, excluded.${column})`,
          [player, code, at],
        );
    }
    if (c.deed) {
      const owned = await db.query(
        `insert into game.deed as d
           (building_code, player_id, price, bought_at, collected_at, business, renovations)
         values ($1, $2, $3, to_timestamp($4::bigint / 1000.0), to_timestamp($5::bigint / 1000.0), $6, $7)
         on conflict (building_code) do update set price = excluded.price, bought_at = excluded.bought_at,
           collected_at = excluded.collected_at, business = excluded.business, renovations = excluded.renovations
           where d.player_id = excluded.player_id`,
        [
          c.deed.building,
          player,
          c.deed.price,
          Math.round(c.deed.boughtAt),
          Math.round(c.deed.collectedAt),
          c.deed.business ?? null,
          c.deed.level ?? 0,
        ],
      );
      // somebody else's: the whole change is refused, so that the money for it is not taken
      if (!owned.rowCount) throw Object.assign(new Error(`${c.deed.building} has another owner`), { code: '23000' });
    }
    if (c.sold) await db.query('delete from game.deed where building_code = $1 and player_id = $2', [c.sold, player]);
    if (c.item) {
      const code = `paint:${c.item}`;
      await itemOf(db, c.item);
      // once per colour: one bought again after it was lost gives nothing more
      await db.query(
        `with got as (
           insert into game.inventory (player_id, item_id, origin, created_at)
           select $1::uuid, i.id, $3::text, to_timestamp($4::bigint / 1000.0) from game.item i
           where i.code = $2 and not exists (select from game.inventory v where v.player_id = $1::uuid and v.item_id = i.id)
           returning item_id)
         insert into game.inventory_log (player_id, item_id, delta_quantity, reason, created_at)
         select $1::uuid, item_id, 1, $3::text, to_timestamp($4::bigint / 1000.0) from got`,
        // a colour nobody paid for was won, not bought
        [player, code, c.opening ? 'loot_box' : c.rows.length ? 'bought_coin' : 'earned', at],
      );
    }
    const drawn = c.opening as Partial<Drawn> | undefined;
    if (drawn?.table && drawn.code && drawn.pool && drawn.roll !== undefined) {
      const version = await oddsVersion(db, drawn.table);
      // shortcut: a table never written (the database was down for a whole run before the weights changed) leaves only
      // this line of the opening; the money and the colour are kept
      if (!version) console.error('box opening of unknown odds', JSON.stringify({ player, at, ...drawn }));
      else {
        const written = await db.query(
          `insert into game.loot_opening (player_id, box_version_id, drop_id, roll, pool, created_at, wallet_entry_id)
           select $1, $2, d.id, $3, $4, to_timestamp($5::bigint / 1000.0),
             (select id from game.wallet_entry where idempotency_key = $7)
           from game.loot_drop d join game.item i on i.id = d.item_id
           where d.box_version_id = $2 and i.code = $6`,
          [
            player,
            version,
            drawn.roll,
            drawn.pool,
            at,
            `paint:${drawn.code}`,
            c.rows.find((r) => r.reason === 'loot_box' && !isWorld(r.account))?.key,
          ],
        );
        // a colour the version does not have: nothing of the change is taken
        if (!written.rowCount) throw Object.assign(new Error(`no drop of ${drawn.code}`), { code: '23000' });
      }
    }
    // in absolute numbers, so a repeat or an older one changes nothing; code and mahalla are the day's first
    const daily = (c as Change & { daily?: Daily }).daily;
    for (const t of daily?.tasks ?? []) {
      await db.query(
        `insert into game.daily_task (player_id, day, slot, code, mahalla, done, paid)
         values ($1, ${DAY('$2')}, $3, $4, $5, $6, $7)
         on conflict (player_id, day, slot)
           do update set done = greatest(daily_task.done, excluded.done), paid = daily_task.paid or excluded.paid`,
        [player, daily!.day, t.slot, t.code, daily!.mahalla, t.done, t.paid],
      );
      if (t.slot === 2 && t.paid)
        await db.query(
          `insert into game.daily_closed (day, mahalla) values (${DAY('$1')}, $2) on conflict do nothing`,
          [daily!.day, daily!.mahalla],
        );
    }
    if (c.unfriend && isAccount(c.unfriend))
      await db.query(
        'delete from social.friendship where (requester_id, addressee_id) in (($1::uuid, $2::uuid), ($2::uuid, $1::uuid))',
        [c.player, c.unfriend],
      );
    if (c.friend && isAccount(c.friend)) {
      // what a block of theirs is writing now is waited for, and then seen; in the order of the ids, against deadlock
      await db.query('select from iam.account where id in ($1, $2) order by id for no key update', [
        c.player,
        c.friend,
      ]);
      // One row for a pair, whoever asked first. A guest's friendship lasts the visit: kept, it would let the friend
      // follow them from day to day.
      await db.query(
        `insert into social.friendship (requester_id, addressee_id, state, accepted_at)
         select $1::uuid, $2::uuid, 'accepted', to_timestamp($3::bigint / 1000.0)
         where (select count(*) from iam.account where id in ($1::uuid, $2::uuid) and state in ('active', 'suspended')) = 2
           and not exists (select from iam.block
             where guest_code = '' and (account_id, blocked_id) in (($1::uuid, $2::uuid), ($2::uuid, $1::uuid)))
           and not exists (select from social.friendship
             where (requester_id, addressee_id) in (($1::uuid, $2::uuid), ($2::uuid, $1::uuid)))`,
        [c.player, c.friend, at],
      );
    }
  }

  async function apply(e: Entry) {
    const db = await pool.connect();
    let broken: Error | undefined;
    try {
      await db.query('begin');
      await change(db, e.at, e.change);
      await db.query('commit');
    } catch (error) {
      await db.query('rollback').catch((r) => (broken = r));
      throw error;
    } finally {
      db.release(broken);
    }
  }

  const journal = openJournal<Entry>(file, apply, hopeless);

  /** The newest place not yet written, one per account: an outage cannot make it grow, and money does not wait for it. */
  const places = new Map<string, Place>();
  let writing = Promise.resolve();
  let asked = false;
  async function writePlaces() {
    asked = false; // whatever is kept from now on asks for another pass
    const batch = [...places];
    if (!batch.length) return;
    const where = batch.map(([, [x, , z]]) => toLonLat(x, z));
    try {
      await pool.query(
        `update game.player p set last_position = ${point}(v.lon, v.lat, v.y), 4326), last_heading_deg = v.heading
         from unnest($1::uuid[], $2::float8[], $3::float8[], $4::float8[], $5::numeric[]) as v(account, lon, lat, y, heading)
         where p.account_id = v.account
           and not exists (select from iam.account a where a.id = p.account_id and a.state = 'deleted')`,
        [
          batch.map(([account]) => account),
          where.map((w) => w.lon),
          where.map((w) => w.lat),
          batch.map(([, [, y]]) => y),
          // compass degrees: our yaw 0 looks south
          batch.map(([, [, , , yaw]]) => ((((180 - (yaw * 180) / Math.PI) % 360) + 360) % 360).toFixed(2)),
        ],
      );
      for (const [account, place] of batch) if (places.get(account) === place) places.delete(account);
    } catch (e) {
      console.error('places not saved, will try again', (e as Error).message);
    }
  }
  const writeSoon = () => {
    // one pass for all that are kept in the same moment
    if (!asked) writing = writing.then(writePlaces);
    asked = true;
    return writing;
  };

  async function read(account: string): Promise<Saved | undefined> {
    await journal.settled(3000);
    const p = await one(pool, 'select id, xp from game.player where account_id = $1', [account]);
    if (!p) return undefined;
    const wallet = await one(
      pool,
      `select w.balance from game.wallet w join game.coin k on k.id = w.coin_id and k.code = 'som' where w.player_id = $1`,
      [p.id],
    );
    const today = await pool.query(
      `select r.code, sum(e.amount)::int as n from game.xp_entry e join game.xp_rule r on r.id = e.rule_id
       where e.player_id = $1
         and e.created_at >= date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent'
       group by r.code`,
      [p.id],
    );
    const found = await pool.query('select code, found_at, photo_at from game.player_place where player_id = $1', [
      p.id,
    ]);
    // the kinds of work ever finished: finishing a job of a kind gives experience under the kind's own rule
    const worked = await pool.query(
      `select r.code from game.xp_rule r where r.code = any($2)
         and exists (select from game.xp_entry e where e.player_id = $1 and e.rule_id = r.id) order by r.code`,
      [p.id, Object.keys(TARIFF)],
    );
    // A block hides a friend even where one made before it is still on record; one by the code of a guest's visit
    // does not (see the moderation feature).
    const friends = await pool.query(
      `select a.id from social.friendship f
       join iam.account a on a.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end
       where $1 in (f.requester_id, f.addressee_id) and f.state = 'accepted' and a.state in ('active', 'suspended')
         and not exists (select from iam.block b
           where b.guest_code = '' and (b.account_id, b.blocked_id) in (($1, a.id), (a.id, $1)))`,
      [account],
    );
    const items = await pool.query(
      `select substr(i.code, 7) as code from game.inventory v join game.item i on i.id = v.item_id
       where v.player_id = $1 and i.code like 'paint:%' order by v.created_at`,
      [p.id],
    );
    // A box is paid for with what it gives, so the wallet is the record of what went on boxes; 32 days cover a month.
    const boxes = await pool.query(
      `select e.created_at, e.delta, v.table_hash, o.roll, o.pool, substr(i.code, 7) as code
       from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
       left join lateral (
         select box_version_id, drop_id, roll, pool from game.loot_opening where wallet_entry_id = e.id
         union all
         -- written by the server of before while this one was starting: by the time, when one payment fits
         select box_version_id, drop_id, roll, pool from game.loot_opening a
         where a.wallet_entry_id is null and a.player_id = w.player_id and a.created_at = e.created_at and 1 = (
           select count(*) from game.wallet_entry x
           where x.wallet_id = e.wallet_id and x.reason = 'loot_box' and x.created_at = e.created_at)
         limit 1) o on true
       left join game.loot_box_version v on v.id = o.box_version_id
       left join game.loot_drop d on d.id = o.drop_id
       left join game.item i on i.id = d.item_id
       where w.player_id = $1 and e.reason = 'loot_box' and e.created_at > now() - interval '32 days'
       order by e.created_at`,
      [p.id],
    );
    // what fines have taken today, so that a restart does not open the day's cap again (PLAY-41)
    const fined = await one(
      pool,
      `select coalesce(-sum(e.delta), 0)::int as amount, (extract(epoch from now()) * 1000)::bigint as at
       from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
       where w.player_id = $1 and e.reason = 'fine' and e.delta < 0
         and e.created_at >= date_trunc('day', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent'`,
      [p.id],
    );
    const day = tashkentDay(Date.now());
    const tasks = await pool.query(
      `select slot, code, mahalla, done, paid from game.daily_task where player_id = $1 and day = ${DAY('$2')}
       order by slot`,
      [p.id, day],
    );
    return {
      // spread so that it compiles before `Saved.daily` is in the contract too (play)
      ...(tasks.rows[0] && {
        daily: {
          day,
          mahalla: tasks.rows[0].mahalla,
          tasks: tasks.rows.map((t) => ({ slot: t.slot, code: t.code, done: t.done, paid: t.paid })),
        } satisfies Daily,
      }),
      // spread so that it compiles before `Saved.fined` is in the contract too (play, #754)
      ...(fined!.amount > 0 && { fined: { amount: Number(fined!.amount), at: Number(fined!.at) } }),
      // spread so that it compiles before `Saved.done` is in the contract too (play, #459)
      ...{ done: worked.rows.map((r) => r.code as JobKind) },
      items: items.rows.map((r) => r.code),
      openings: boxes.rows.map((r) => ({
        at: r.created_at.getTime(),
        price: -Number(r.delta),
        ...(r.table_hash && r.pool && { table: r.table_hash, roll: Number(r.roll), pool: r.pool, code: r.code }),
      })),
      friends: friends.rows.map((r) => r.id),
      balance: Number(wallet?.balance ?? 0),
      progress: {
        xp: Number(p.xp),
        day: tashkentDay(Date.now()),
        today: Object.fromEntries(today.rows.map((r) => [r.code, r.n])),
      },
      album: {
        found: found.rows.filter((r) => r.found_at).map((r) => r.code),
        photos: found.rows.filter((r) => r.photo_at).map((r) => r.code),
      },
    };
  }
  async function stored(account: string): Promise<Place | undefined> {
    const p = await one(
      pool,
      `select ST_X(last_position) as lon, ST_Y(last_position) as lat, ST_Z(last_position) as y, last_heading_deg as heading
       from game.player where account_id = $1 and last_position is not null`,
      [account],
    );
    if (!p) return undefined;
    const { x, z } = toWorld(p.lon, p.lat);
    return [x, p.y, z, ((180 - Number(p.heading)) * Math.PI) / 180];
  }

  // Nothing is sold before the rules are made, and they are not made before `deeds`, which repeats a check that could
  // not be run at the start.
  let sound = true;
  let checked = false;
  async function checkOdds() {
    if (checked) return;
    sound = await keepOdds().catch((e: Error) => {
      if (!hopeless(e)) throw e;
      console.error('box odds refused by the database:', e.message);
      return false;
    });
    checked = true;
    if (!sound) console.error(`box odds ${BOX_TABLE} cannot be vouched for: accounts are sold no boxes or colours`);
  }
  await checkOdds().catch((e: Error) => console.error('box odds not written yet:', e.message));

  return {
    /** A box opening is written down with what it was drawn from. */
    get keepsOpenings() {
      return checked && sound;
    },
    /** The day's tasks and counts are written down, so the rules may give and pay them. */
    keepsDaily: true,
    /** What the store has of one day, by mahalla, for a restarted server's rules. */
    async dailyTotals(day = tashkentDay(Date.now())): Promise<DailyTotals> {
      await journal.settled(3000);
      const by = await pool.query(
        `select mahalla, coalesce(sum(done) filter (where slot = 2), 0)::int as total,
           count(distinct player_id) filter (where done > 0)::int as players
         from game.daily_task where day = ${DAY('$1')} group by mahalla`,
        [day],
      );
      const closed = await pool.query(`select mahalla from game.daily_closed where day = ${DAY('$1')}`, [day]);
      return {
        day,
        totals: Object.fromEntries(by.rows.map((r) => [r.mahalla, r.total])),
        players: Object.fromEntries(by.rows.map((r) => [r.mahalla, r.players])),
        closed: closed.rows.map((r) => r.mahalla),
      };
    },
    /** The `store` of the play rules. Never throws. */
    store(c: Change) {
      // the disk is waited for only when money or experience moved: free actions must not stall the game
      if (isAccount(c.player)) journal.add({ at: Date.now(), change: c }, c.rows.length > 0 || !!c.xp || !!c.item);
    },
    keep(account: string, place: Place) {
      if (!isAccount(account) || !place.every(Number.isFinite)) return;
      places.set(account, place);
      void writeSoon();
    },
    /** What the rules start from. Rejects when the database cannot say: then nobody must be taken for a newcomer. */
    load: (account: string) => (isAccount(account) ? within(4000, read(account)) : Promise.resolve(undefined)),
    async place(account: string): Promise<Place | undefined> {
      if (!isAccount(account)) return undefined;
      return places.get(account) ?? (await within(4000, stored(account)));
    },
    /** Who owns which building, for the start of the rules. An owner is named by the account, as in `Change.player`. */
    async deeds(): Promise<Deed[]> {
      await journal.settled(3000);
      await checkOdds();
      const r = await pool.query(
        `select d.building_code, p.account_id, d.price, d.bought_at, d.collected_at, d.business, d.renovations
         from game.deed d join game.player p on p.id = d.player_id`,
      );
      return r.rows.map((d) => ({
        building: d.building_code,
        owner: d.account_id,
        price: Number(d.price),
        boughtAt: d.bought_at.getTime(),
        collectedAt: d.collected_at.getTime(),
        // absent rather than empty: the rules ask whether there is one
        ...(d.business ? { business: d.business } : {}),
        ...(d.renovations ? { level: d.renovations } : {}),
      }));
    },
    /** Within the five seconds the server waits; unsaved changes stay in the file. */
    async close() {
      await within(1500, writeSoon()).catch((e) => console.error(e.message));
      await journal.close(2500);
      await pool.end();
    },
  };
}
export type Saves = Awaited<ReturnType<typeof openSaves>>;
