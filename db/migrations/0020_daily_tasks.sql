-- The day's tasks (SRV-51): each player's own count and whether its prize was paid, and where a mahalla's shared task
-- was reached. The rules are the game's (core/rules/daily.ts); rows older than 60 days are removed.
create table game.daily_task (
  player_id uuid not null,
  day date not null,
  slot smallint not null,
  code text not null,
  mahalla text not null,
  done integer not null,
  paid boolean default false not null,
  primary key (player_id, day, slot),
  check (slot between 0 and 2),
  check (done >= 0)
);
create table game.daily_closed (
  day date not null,
  mahalla text not null,
  primary key (day, mahalla)
);
alter table game.daily_task add constraint daily_task_player_id_fk foreign key (player_id) references game.player (id);
create index on game.daily_task (day, slot, mahalla);
comment on table game.daily_task is 'Bir o''yinchining bir kunlik vazifasi: o''z hissasi va mukofot berilgani (60 kun turadi)';
comment on table game.daily_closed is 'Mahallaning umumiy vazifasi shu kuni bajarildi: hisob o''chirilsa ham qayta ochilmaydi';
grant select, insert, update (done, paid) on game.daily_task to uz3d_game;
grant select, insert on game.daily_closed to uz3d_game;
grant select, delete on game.daily_task, game.daily_closed to uz3d_api;
