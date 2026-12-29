-- The race of the week (SRV-48): one of the tracks for a Tashkent week, put down by the game server, and its
-- ten fastest paid once when the week is over.
create table game.week_race (
  week date not null,
  track_id uuid not null,
  paid_at timestamptz,
  primary key (week)
);
alter table game.week_race add constraint week_race_track_id_fk foreign key (track_id) references game.race_track (id);
create index on game.week_race (track_id);
comment on table game.week_race is 'Haftaning poygasi: hafta boshi (dushanba, Toshkent), trassasi va mukofot berilgan vaqt';
create function game.week_race_prizes() returns integer[] language sql immutable as
  $$ select array[150000, 100000, 70000, 30000, 30000, 30000, 30000, 30000, 30000, 30000] $$;
-- The level a prize asks for, the same as a gift does: a throwaway account has none of it.
create function game.week_race_level() returns integer language sql immutable as $$ select 3 $$;
-- Pays the fastest of a finished week, once: the week's row is taken first, in the same transaction as the money.
-- Of the people the ranking shows (apps/api/src/race.ts), those of that level with no suspension at any time since
-- the week began. A day after its end, so that a cheated time of its last hour can still be acted on.
create function game.pay_week_race(the_week date) returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  prizes constant integer[] := game.week_race_prizes();
  today constant date := (now() at time zone 'Asia/Tashkent')::date;
  track uuid;
  purse uuid;
  winner record;
  n integer := 0;
begin
  update game.week_race set paid_at = now()
    where week = the_week and paid_at is null and week + 8 <= today
    returning track_id into track;
  if track is null then return 0; end if;
  for winner in
    select g.id as player, a.id as account
    from game.best_time b
    join game.player g on g.id = b.player_id
    join iam.account a on a.id = g.account_id
    where b.track_id = track and b.period = 'w:' || to_char(the_week, 'YYYY-MM-DD')
      and a.state in ('guest', 'active') and g.level >= game.week_race_level()
      and not exists (select from social.sanction s where s.account_id = a.id and s.revoked_at is null
        and s.kind in ('suspension', 'permanent_ban')
        and s.active && tstzrange(the_week::timestamp at time zone 'Asia/Tashkent', null))
      and exists (select from iam.identity i where i.account_id = a.id)
      and (a.age_mode = 'adult' or extract(year from age(today, a.birth_date)) >= 18)
    order by b.time_ms, b.updated_at
    limit cardinality(prizes)
  loop
    n := n + 1;
    insert into game.coin (code, name) values ('som', '{"uz":"so‘m","ru":"сум","en":"soum"}')
      on conflict (code) do nothing;
    insert into game.wallet (player_id, coin_id) select winner.player, id from game.coin where code = 'som'
      on conflict do nothing;
    select w.id into purse from game.wallet w join game.coin k on k.id = w.coin_id and k.code = 'som'
      where w.player_id = winner.player;
    insert into game.wallet_entry (wallet_id, delta, balance_after, reason, idempotency_key)
      values (purse, prizes[n], 0, 'race', 'week-race:' || to_char(the_week, 'YYYY-MM-DD') || '@' || winner.account);
    insert into game.achievement (code, title, description, rarity, condition) values ('week-race',
      '{"uz":"Hafta poygasi ğolibi","ru":"Призёр гонки недели","en":"Race of the week winner"}',
      '{"uz":"Hafta trassasida eng tez 10 kishidan biri","ru":"В десятке быстрейших на трассе недели","en":"One of the ten fastest on the week''s track"}',
      'rare', '{"week_race_top":10}') on conflict (code) do nothing;
    insert into game.player_achievement (player_id, achievement_id)
      select winner.player, id from game.achievement where code = 'week-race'
      on conflict do nothing;
  end loop;
  return n;
end $$;
revoke execute on function game.pay_week_race(date) from public;
grant execute on function game.pay_week_race(date) to uz3d_game;
grant select, insert (week, track_id) on game.week_race to uz3d_game;
grant select on game.week_race to uz3d_api;
grant select on game.achievement to uz3d_api;
grant select, delete on game.player_achievement to uz3d_api;
