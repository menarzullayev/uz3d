-- What the game server saves and the schema had no place for yet (apps/game/src/save).
create table game.player_place (
  player_id uuid not null,
  code text not null,
  found_at timestamptz,
  photo_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (player_id, code)
);
create table game.deed (
  id uuid default uuidv7() not null,
  building_code text not null,
  player_id uuid not null,
  price bigint not null,
  constraint deed_price_ck check (price >= 0),
  bought_at timestamptz not null,
  collected_at timestamptz not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  primary key (id),
  unique (building_code)
);
alter table game.player_place add constraint player_place_player_id_fk foreign key (player_id) references game.player (id);
alter table game.deed add constraint deed_player_id_fk foreign key (player_id) references game.player (id);
create index on game.deed (player_id);
comment on table game.player_place is 'Topilgan va suratga olingan shahar joyi, o''yin qoidalaridagi kod bo''yicha';
comment on table game.deed is 'Sotib olingan binoning egasi; bld.building to''lguncha bino kod bilan nomlanadi';
create trigger touch before update on game.player_place for each row execute function core.touch();
create trigger touch before update on game.deed for each row execute function core.touch();
