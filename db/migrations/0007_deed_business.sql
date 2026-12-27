-- A deed keeps what runs in the building and how often it was renovated, so that players with accounts may have them.
alter table game.deed add column business jsonb;
alter table game.deed add column renovations smallint default 0 not null;
alter table game.deed add check (renovations >= 0);
comment on column game.deed.business is 'Binoda ishlayotgan biznes: turi, xodimlari, ta''minoti, kassasi (packages/core rules/business.ts)';
comment on column game.deed.renovations is 'Necha marta ta''mirlangan; ijara shunga qarab o''sadi';
