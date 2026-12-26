-- Uzbek text: `uz` is the new alphabet (Ö Ğ Ş Ç); `uz_latn` (current Latin) and `uz_cyrl` are derived from it.
alter domain core.i18n drop constraint i18n_check;
alter domain core.i18n add constraint i18n_check check (jsonb_typeof(value) = 'object' and value <> '{}'::jsonb and value - array['uz','uz_latn','uz_cyrl','kaa','ru','en'] = '{}'::jsonb);
comment on domain core.i18n is 'Ko''p tilli matn: uz (yangi alifbo, asosiy), uz_latn va uz_cyrl (hosila), kaa, ru, en';
comment on table core.language is 'Tizim tillari: o''zbek (yangi alifbo, amaldagi lotin, kirill), qoraqalpoq, rus, ingliz';
comment on column core.language.code is 'uz, uz_latn, uz_cyrl, kaa, ru, en';

create or replace function core.search_key(value text) returns text language sql immutable strict parallel safe as $$
  select trim(regexp_replace(replace(replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(normalize(value)),
        'ш','sh'),'щ','sh'),'ч','ch'),'ю','yu'),'я','ya'),'ё','yo'),'ц','ts'),'ж','j'),'ў','o'),'ғ','g'),'ş','sh'),'ç','ch'),
      'öğабвгдезийклмнопрстуфхыэқҳъь' || 'ʻʼ‘’`´''ʹ',
      'ogabvgdeziyklmnoprstufxieqh'),
    'ye', 'e'), 'ts', 's'),  -- Cyrillic е and ц are written both ways in Latin
    '\s+', ' ', 'g'))
$$;
update geo.feature_name set search_key = core.search_key(value) where search_key <> core.search_key(value);
-- A street key has no single source column; folding the old key again gives the new one.
update geo.street set search_key = core.search_key(search_key) where search_key <> core.search_key(search_key);
