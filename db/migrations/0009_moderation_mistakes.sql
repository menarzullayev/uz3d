-- A moderator's right asks for a recent sign-in, and a permanent ban can be appealed a second time.
alter table iam.permission add column signed_in_within interval;
comment on column iam.permission.signed_in_within is 'Bu amal uchun shu vaqt ichida qayta kirgan bo''lishi kerak';
update iam.permission set signed_in_within = interval '12 hours' where code like 'moderation.%';
alter table social.appeal add column round smallint default 1 not null;
alter table social.appeal add column decided_at timestamptz;
-- kept apart from updated_at, which the clean-up of old words moves
update social.appeal set decided_at = updated_at where state <> 'pending';
alter table social.appeal drop constraint appeal_sanction_id_key;
alter table social.appeal add unique (sanction_id, round);
alter table social.appeal add check (round between 1 and 2);
