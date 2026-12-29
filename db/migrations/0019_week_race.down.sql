drop function game.pay_week_race(date);
drop function game.week_race_prizes();
drop function game.week_race_level();
revoke select on game.achievement from uz3d_api;
revoke select, delete on game.player_achievement from uz3d_api;
drop table game.week_race;
