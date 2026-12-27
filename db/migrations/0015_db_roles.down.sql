drop owned by uz3d_api, uz3d_game;
alter function game.apply_wallet_entry() security invoker reset search_path;
do $$ declare r text; begin
  execute format('grant temporary on database %I to public', current_database());
  -- roles belong to the whole server: one that another database still grants to stays
  foreach r in array array['uz3d_api', 'uz3d_game'] loop
    begin
      execute format('drop role %I', r);
    exception when dependent_objects_still_exist then null;
    end;
  end loop;
end $$;
