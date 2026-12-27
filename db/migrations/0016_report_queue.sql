-- The moderators' list takes turns among reporters, and says how long a case waits unread (apps/api/src/moderation.ts).
alter table social.report add column network text check (length(network) <= 64);
comment on column social.report.network is 'Shikoyat kelgan tarmoqning kunlik maxfiy tuz bilan olingan belgisi: manzil saqlanmaydi, ish hal bo''lgach bir kundan keyin o''chiriladi';
alter table social.moderation_case add column read_at timestamptz;
comment on column social.moderation_case.read_at is 'Nazoratchi ochiq ishni oxirgi marta ochgan vaqt';
create index on social.moderation_case (state);
