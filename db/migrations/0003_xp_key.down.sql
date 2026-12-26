-- Without the keys a payout could be repeated, so real ones are never dropped.
do $$ begin
  if exists (select from game.xp_entry where idempotency_key <> id::text) then
    raise exception 'xp_entry has payout keys, restore the backup instead';
  end if;
end $$;
alter table game.xp_entry drop column idempotency_key;
