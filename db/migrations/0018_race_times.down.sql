revoke select on game.race_track from uz3d_api;
revoke select, delete on game.best_time from uz3d_api;
revoke select, insert, update on game.race_track from uz3d_game;
revoke select, insert, update on game.best_time from uz3d_game;
drop index game.best_time_track_id_period_time_ms_idx;
alter table game.best_time drop column ghost;
