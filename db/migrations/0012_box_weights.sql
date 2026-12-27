-- The odds of a box in the whole weights it is drawn by, and the payment each opening is of.
alter table game.loot_drop add column weight integer check (weight > 0);
comment on column game.loot_drop.weight is 'Jadvaldagi butun og''irlik: o''yin shu bilan tortadi, ehtimol shundan hisoblanadi';
alter table game.loot_opening add column wallet_entry_id uuid unique;
comment on column game.loot_opening.wallet_entry_id is 'Shu ochilishning to''lovi';
alter table game.loot_opening add constraint loot_opening_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
create or replace function game.guard_drop() returns trigger language plpgsql as $$
begin
  -- the one thing written later: the whole weight of a drop published before weights were kept
  if tg_op = 'UPDATE' and old.weight is null and to_jsonb(new) - 'weight' = to_jsonb(old) - 'weight' then
    return new;
  end if;
  if exists (select from game.loot_box_version v where v.published_at is not null
             and v.id in (coalesce(new.box_version_id, old.box_version_id), coalesce(old.box_version_id, new.box_version_id))) then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
drop trigger append_only on game.loot_opening;
create function game.guard_opening() returns trigger language plpgsql as $$
begin
  -- added only, but for the one thing written later: which payment an opening of before was of
  if tg_op = 'UPDATE' and old.wallet_entry_id is null
     and to_jsonb(new) - 'wallet_entry_id' = to_jsonb(old) - 'wallet_entry_id' then
    return new;
  end if;
  raise exception '% jadvali faqat qo''shiladi, o''zgartirilmaydi', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
end $$;
create trigger append_only before update or delete on game.loot_opening for each row execute function game.guard_opening();
create function game.check_opening_payment() returns trigger language plpgsql as $$
begin
  if new.wallet_entry_id is not null and not exists (
      select from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
      where e.id = new.wallet_entry_id and w.player_id = new.player_id) then
    raise exception 'To''lov shu o''yinchiniki emas' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger payment before insert or update of wallet_entry_id on game.loot_opening for each row execute function game.check_opening_payment();
-- those written before: the payment of the same player at the same moment
with fits as (
  select o.id as opening, e.id as entry,
    count(*) over (partition by o.id) as entries, count(*) over (partition by e.id) as openings
  from game.loot_opening o
  join game.wallet w on w.player_id = o.player_id
  join game.wallet_entry e on e.wallet_id = w.id and e.reason = 'loot_box' and e.created_at = o.created_at
  where o.wallet_entry_id is null and not exists (select from game.loot_opening x where x.wallet_entry_id = e.id))
update game.loot_opening o set wallet_entry_id = f.entry from fits f
where o.id = f.opening and f.entries = 1 and f.openings = 1;
