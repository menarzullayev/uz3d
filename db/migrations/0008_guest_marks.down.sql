delete from iam.block a using iam.block b
where a.account_id = b.account_id and a.blocked_id = b.blocked_id and a.guest_code > b.guest_code;
alter table iam.block drop constraint block_pkey;
alter table iam.block add primary key (account_id, blocked_id);
alter table iam.block drop column guest_code;
alter table social.report drop column as_guest;
