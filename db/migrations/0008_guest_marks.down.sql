-- The version before knows neither mark: it would list a sealed block, and export a sealed report, with the guest's
-- permanent code. The blocks go, and the reports stay in their cases without saying to their author about whom.
delete from iam.block where guest_code <> '';
update social.report set target_account_id = null where guest_code <> '';
alter table iam.block drop constraint block_pkey;
alter table iam.block add primary key (account_id, blocked_id);
alter table iam.block drop column guest_code;
alter table social.report drop column guest_code;
alter table social.report drop column counted_at;
alter table social.report drop column repeats;
