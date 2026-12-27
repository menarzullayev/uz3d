-- The odds of a box in the whole weights it is drawn by, and the payment each opening is of.
alter table game.loot_drop add column weight integer check (weight > 0);
comment on column game.loot_drop.weight is 'Jadvaldagi butun og''irlik: o''yin shu bilan tortadi, ehtimol shundan hisoblanadi';
alter table game.loot_opening add column wallet_entry_id uuid unique;
comment on column game.loot_opening.wallet_entry_id is 'Shu ochilishning to''lovi';
alter table game.loot_opening add constraint loot_opening_wallet_entry_id_fk foreign key (wallet_entry_id) references game.wallet_entry (id);
-- those written before: the payment of the same player at the same moment
alter table game.loot_opening disable trigger append_only;
update game.loot_opening o set wallet_entry_id = e.id
  from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
  where w.player_id = o.player_id and e.created_at = o.created_at and e.reason = 'loot_box';
alter table game.loot_opening enable trigger append_only;
