-- What was made by the code of one visit of a guest stays about that visit: telling that two codes are one person, or
-- that a guest became an account, is what the codes are there to prevent.
alter table iam.block add column guest_code text default '' not null;
alter table iam.block drop constraint block_pkey;
alter table iam.block add primary key (account_id, blocked_id, guest_code);
alter table social.report add column guest_code text default '' not null;
alter table social.report add column counted_at timestamptz;
alter table social.report add column repeats integer default 0 not null;
update social.report set counted_at = created_at where case_id is not null;
comment on column iam.block.guest_code is 'Blok mehmonning bir tashrifdagi muhrlangan kodi bilan qo''yilgan bo''lsa o''sha kod; aks holda bo''sh';
comment on column social.report.guest_code is 'Shikoyat mehmonning muhrlangan kodi bilan qilingan bo''lsa o''sha kod: eksportda kimligi aytilmaydi';
comment on column social.report.counted_at is 'Ishga qo''shilgan vaqt; bo''sh bo''lsa nazoratchiga ko''rinmaydi va 30 kundan keyin o''chiriladi';
comment on column social.report.repeats is 'Shu so''zlar shu kod bilan yana necha marta yuborilgan';
