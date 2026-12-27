-- a case that waits for a second appeal would wait for ever once the appeal is gone
update social.moderation_case set state = 'closed' where id in (
  select s.case_id from social.sanction s join social.appeal a on a.sanction_id = s.id
  where a.round > 1 and a.state = 'pending' and s.case_id is not null);
delete from social.appeal where round > 1;
alter table social.appeal drop constraint appeal_sanction_id_round_key;
alter table social.appeal add unique (sanction_id);
alter table social.appeal drop column round;
alter table social.appeal drop column decided_at;
alter table iam.permission drop column signed_in_within;
