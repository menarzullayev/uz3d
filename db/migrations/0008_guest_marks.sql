-- What was made by the code of one visit of a guest stays about that visit: telling that two codes are one person, or
-- that a guest became an account, is what the codes are there to prevent.
alter table iam.block add column guest_code text default '' not null;
alter table iam.block drop constraint block_pkey;
alter table iam.block add primary key (account_id, blocked_id, guest_code);
alter table social.report add column as_guest boolean default false not null;
comment on column iam.block.guest_code is 'Blok mehmonning bir tashrifdagi muhrlangan kodi bilan qo''yilgan bo''lsa o''sha kod; aks holda bo''sh';
comment on column social.report.as_guest is 'Shikoyat mehmonning muhrlangan kodi bilan qilingan: eksportda kimligi aytilmaydi';
