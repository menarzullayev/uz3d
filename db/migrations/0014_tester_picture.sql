-- A tester's report may carry a picture of the game (apps/api/src/faults.ts).
alter table ops.support_message add column picture bytea check (octet_length(picture) <= 120000);
comment on column ops.support_message.picture is 'Sinovchi yuborgan o''yin rasmi (JPEG)';
