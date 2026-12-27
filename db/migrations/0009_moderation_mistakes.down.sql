delete from social.appeal where round > 1;
alter table social.appeal drop constraint appeal_sanction_id_round_key;
alter table social.appeal add unique (sanction_id);
alter table social.appeal drop column round;
alter table social.appeal drop column decided_at;
alter table iam.permission drop column signed_in_within;
