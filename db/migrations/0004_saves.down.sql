-- Saved progress is never dropped by a rollback.
do $$ begin
  if exists (select from game.player_place) or exists (select from game.deed) then
    raise exception 'there are saved places or deeds, restore the backup instead';
  end if;
end $$;
drop table game.deed;
drop table game.player_place;
