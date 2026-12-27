-- A report made in the street carries what its reporter heard the reported player say: the game server writes it.
alter table social.report add column heard jsonb check (jsonb_array_length(heard) <= 500);
comment on column social.report.heard is 'Shikoyat qilinganning shikoyatchi eshitgan oxirgi satrlari: o''yin serveri yozadi, shikoyatchi emas; matn o''chirilganda bu ham o''chadi';
