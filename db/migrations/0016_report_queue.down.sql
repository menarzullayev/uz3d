drop index social.moderation_case_state_idx;
alter table social.moderation_case drop column read_at;
alter table social.report drop column network;
