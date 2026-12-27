comment on column game.loot_opening.server_seed_hash is null;
alter table game.loot_opening alter column server_seed_hash drop default;
alter table game.loot_opening drop column pool;
alter table game.loot_box_version drop constraint loot_box_version_loot_box_id_table_hash_key;
alter table game.loot_box_version drop column table_hash;
