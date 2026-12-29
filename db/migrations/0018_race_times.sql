-- A best time keeps the path it was driven on, for its ghost (packed: packages/core ghost.ts). The game server writes
-- the times and their tracks; the account service shows them, hands them out and erases them.
alter table game.best_time add column ghost text;
alter table game.best_time add check (octet_length(ghost) <= 65536);
comment on column game.best_time.ghost is 'Shu o''tishda bosib o''tilgan yo''l, arvoh uchun siqilgan (packages/core ghost.ts)';
create index on game.best_time (track_id, period, time_ms);
grant select, insert, update (time_ms, ghost, updated_at) on game.best_time to uz3d_game;
grant select, insert, update (kind, path, length_m) on game.race_track to uz3d_game;
grant select, delete on game.best_time to uz3d_api;
grant select on game.race_track to uz3d_api;
