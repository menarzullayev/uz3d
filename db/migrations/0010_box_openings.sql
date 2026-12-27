-- A box opening is written down with what it was drawn from, so that the player can check it.
alter table game.loot_box_version add column table_hash text;
comment on column game.loot_box_version.table_hash is 'Ehtimollar jadvalining xeshi: shu jadval bo''yicha ochilishlar shu versiyaga yoziladi';
alter table game.loot_box_version add unique (loot_box_id, table_hash);
alter table game.loot_opening add column pool text[];
comment on column game.loot_opening.pool is 'Shu ochilishda chiqishi mumkin bo''lganlar: egasida yo''q ranglar';
alter table game.loot_opening alter column server_seed_hash set default '';
comment on column game.loot_opening.server_seed_hash is 'Server urug''i oldindan e''lon qilinmaguncha bo''sh';
