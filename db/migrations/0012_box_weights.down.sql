drop trigger payment on game.loot_opening;
drop function game.check_opening_payment();
drop trigger append_only on game.loot_opening;
create trigger append_only before update or delete on game.loot_opening for each row execute function core.forbid_change();
drop function game.guard_opening();
create or replace function game.guard_drop() returns trigger language plpgsql as $$
begin
  if exists (select from game.loot_box_version v where v.published_at is not null
             and v.id in (coalesce(new.box_version_id, old.box_version_id), coalesce(old.box_version_id, new.box_version_id))) then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
alter table game.loot_opening drop column wallet_entry_id;
alter table game.loot_drop drop column weight;
