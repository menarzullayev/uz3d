-- Fails, and changes nothing, while any row still uses `uz_latn`: text is never thrown away.
alter domain core.i18n drop constraint i18n_check;
alter domain core.i18n add constraint i18n_check check (jsonb_typeof(value) = 'object' and value <> '{}'::jsonb and value - array['uz','uz_cyrl','kaa','ru','en'] = '{}'::jsonb);
comment on domain core.i18n is 'Ko''p tilli matn: uz, uz_cyrl, kaa, ru, en';
comment on table core.language is 'Tizim tillari: o''zbek lotin, o''zbek kirill, qoraqalpoq, rus, ingliz';
comment on column core.language.code is 'uz, uz_cyrl, kaa, ru, en';

create or replace function core.search_key(value text) returns text language sql immutable strict parallel safe as $$
  select trim(regexp_replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(value),
        'ш','sh'),'щ','sh'),'ч','ch'),'ю','yu'),'я','ya'),'ё','yo'),'ц','ts'),'ж','j'),'ў','o'),'ғ','g'),
      'абвгдезийклмнопрстуфхыэқҳъь' || 'ʻʼ‘’`´''ʹ',
      'abvgdeziyklmnoprstufxieqh'),
    '\s+', ' ', 'g'))
$$;
update geo.feature_name set search_key = core.search_key(value) where search_key <> core.search_key(value);
