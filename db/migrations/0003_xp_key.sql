-- One payout gives experience once, also after a restart (packages/core/src/rules/reward.ts, XpEntry.key).
alter table game.xp_entry add column idempotency_key text;
update game.xp_entry set idempotency_key = id::text;
alter table game.xp_entry alter column idempotency_key set not null;
alter table game.xp_entry add constraint xp_entry_idempotency_key_key unique (idempotency_key);
comment on column game.xp_entry.idempotency_key is 'Bitta to''lov tajribani bir marta beradi';
