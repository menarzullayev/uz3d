-- Positive and negative checks of the unified schema. Everything is rolled back at the end.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
begin;
create schema t;
create table t.result (n serial, name text, ok boolean, detail text);
create function t.ok(name text, cond boolean, detail text default '') returns void language sql as
  $$ insert into t.result(name, ok, detail) values (name, coalesce(cond, false), detail) $$;
-- Runs a statement that must fail with the given SQLSTATE
create function t.fails(name text, state text, stmt text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
    set constraints all immediate;
    set constraints all deferred;
  exception when others then
    insert into t.result(name, ok, detail) values (name, sqlstate = state, sqlstate || ' ' || left(sqlerrm, 110));
    return;
  end;
  insert into t.result(name, ok, detail) values (name, false, 'xato kutilgan edi, lekin o''tib ketdi');
end $$;
create function t.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Base rows
insert into core.language(id, code, name, script) values (t.id(1), 'uz', '{"uz":"O''zbekcha"}', 'latin');
insert into core.currency(id, code, numeric_code, name) values (t.id(1), 'UZS', 860, '{"uz":"so''m"}');
insert into core.unit(id, code, name, quantity) values (t.id(1), 'C', '{"uz":"gradus"}', 'temperature');
insert into core.code_list(id, code, name) values (t.id(1), 'test', '{"uz":"sinov"}');
insert into core.code_value(id, list_id, code, name) values (t.id(1), t.id(1), 'a', '{"uz":"a"}');
insert into pipe.data_source(id, code, name, kind) values (t.id(1), 'osm', '{"uz":"OpenStreetMap"}', 'open_data');
insert into pipe.dataset(id, data_source_id, code, name, format, access) values (t.id(1), t.id(1), 'osm-uz', '{"uz":"OSM"}', 'pbf', 'public');
insert into geo.admin_unit(id, level, name, soato) values (t.id(1), 'country', '{"uz":"O''zbekiston"}', '17'), (t.id(2), 'city', '{"uz":"Samarqand"}', '1718401');
update geo.admin_unit set parent_id = t.id(1) where id = t.id(2);
insert into geo.feature(id, class, centroid) select t.id(n), 'building', 'SRID=4326;POINT(66.97 39.65)' from generate_series(1, 5) n;
insert into geo.feature(id, class, centroid) values (t.id(6), 'heritage_object', 'SRID=4326;POINT(66.975 39.6548)');
insert into bld.building(id, footprint, height_m, height_origin, height_confidence)
  select t.id(n), 'SRID=4326;MULTIPOLYGON(((66.97 39.65,66.971 39.65,66.971 39.651,66.97 39.65)))', 9.6, 'neighbour', 0.4 from generate_series(1, 5) n;
insert into hrt.heritage_object(id, feature_id, title, kind, protection_level) values (t.id(1), t.id(6), '{"uz":"Registon"}', 'architecture', 'world');
insert into hrt.protection_zone(heritage_object_id, kind, shape) values (t.id(1), 'core', 'SRID=4326;MULTIPOLYGON(((66.97 39.652,66.98 39.652,66.98 39.658,66.97 39.658,66.97 39.652)))');
insert into iam.account(id, public_code, state) select t.id(n), 'p' || n, 'active' from generate_series(1, 4) n;
insert into game.player(id, account_id) select t.id(n), t.id(n) from generate_series(1, 4) n;
insert into game.coin(id, code, name) values (t.id(1), 'som', '{"uz":"o''yin so''mi"}');
insert into game.wallet(id, player_id, coin_id) values (t.id(1), t.id(1), t.id(1));

-- 1. Domain and basic constraints
select t.fails('ko''p tilli matn: noma''lum til', '23514', $$insert into core.unit(code, name, quantity) values ('x', '{"de":"x"}', 'q')$$);
select t.fails('ko''p tilli matn: bo''sh', '23514', $$insert into core.unit(code, name, quantity) values ('x', '{}', 'q')$$);
select t.fails('binoda balandlik manbasi majburiy', '23502', $$insert into bld.building(id, footprint, height_m, height_confidence) values (t.id(6), 'SRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 0)))', 5, 0.5)$$);
select t.fails('bino balandligi manfiy emas', '23514', $$update bld.building set height_m = -3 where id = t.id(1)$$);
select t.fails('ishonch 0 dan 1 gacha', '23514', $$update bld.building set height_confidence = 1.4 where id = t.id(1)$$);
select t.fails('bino geo.feature siz bo''lmaydi', '23503', $$insert into bld.building(id, footprint, height_m, height_origin, height_confidence) values (t.id(999), 'SRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 0)))', 5, 'tagged', 0.5)$$);
select t.fails('noto''g''ri koordinata tizimi', '22023', $$update bld.building set footprint = 'SRID=3857;MULTIPOLYGON(((0 0,1 0,1 1,0 0)))' where id = t.id(1)$$);
select t.fails('STIR 9 raqam', '23514', $$insert into biz.organisation(name, kind, stir) values ('{"uz":"x"}', 'company', '12345')$$);
select t.fails('OSM yozuvi takrorlanmaydi', '23505', $$insert into pipe.source_record(feature_id, dataset_id, external_id) values (t.id(1), t.id(1), 'w1'), (t.id(1), t.id(1), 'w1')$$);

-- 2. Search key
select t.ok('qidiruv: yangi alifbo = kirill', core.search_key('Toşkent, Çilonzor, Öğuz') = core.search_key('Тошкент, Чилонзор, Ўғуз'), core.search_key('Toşkent, Çilonzor, Öğuz'));
select t.ok('qidiruv: yangi alifbo = amaldagi lotin', core.search_key('TOŞKENT ÇORSU ÖĞUZ') = core.search_key('Toshkent Chorsu Oʻgʻuz'), core.search_key('TOŞKENT ÇORSU ÖĞUZ'));
select t.ok('qidiruv: ajratilgan belgi ham bir xil', core.search_key(U&'O\0308g\0306uz') = core.search_key('Öğuz'), core.search_key(U&'O\0308g\0306uz'));
select t.ok('matn: uz_latn va uz_cyrl qabul qilinadi', ('{"uz":"Şahar","uz_latn":"Shahar","uz_cyrl":"Шаҳар"}'::core.i18n) is not null);
select t.fails('matn: nomaʼlum til rad etiladi', '23514', $$select '{"uz_latin":"x"}'::core.i18n$$);
select t.fails('matn: boʻsh obyekt rad etiladi', '23514', $$select '{}'::core.i18n$$);
select t.ok('qidiruv: е va ц ikki xil yoziladi', core.search_key('Есенин цирк поезд объект') = core.search_key('Yesenin sirk poyezd obyekt') and core.search_key('Конституция лоцман') = core.search_key('Konstitutsiya lotsman'), core.search_key('Есенин цирк поезд объект') || ' / ' || core.search_key('Yesenin sirk poyezd obyekt'));
select t.ok('qidiruv: kirill = lotin', core.search_key('Ғафур Ғулом') = core.search_key('Gʻafur Gʻulom'), core.search_key('Ғафур Ғулом') || ' / ' || core.search_key('Gʻafur Gʻulom'));
select t.ok('qidiruv: apostrof turlari', core.search_key('Oʻzbekiston') = core.search_key('O''zbekiston') and core.search_key('O‘zbekiston') = core.search_key('Ўзбекистон'), core.search_key('Ўзбекистон'));
select t.ok('qidiruv: ш, ч, ю, я', core.search_key('Шарқ Чорсу Юнусобод Янги') = 'sharq chorsu yunusobod yangi', core.search_key('Шарқ Чорсу Юнусобод Янги'));

-- 3. updated_at
update geo.admin_unit set population = 1 where id = t.id(2);
select t.ok('updated_at triggeri bor', (select count(*) > 300 from pg_trigger where tgname = 'touch'), (select count(*)::text from pg_trigger where tgname = 'touch'));

-- 4. Real money ledger
insert into pay.ledger_account(id, code, name, kind, currency_id) values (t.id(1), 'kassa', '{"uz":"Kassa"}', 'asset', t.id(1)), (t.id(2), 'daromad', '{"uz":"Daromad"}', 'income', t.id(1));
insert into pay.ledger_entry(operation_id, account_id, delta_amount) values (t.id(1), t.id(1), 500000), (t.id(1), t.id(2), -500000);
set constraints all immediate; set constraints all deferred;
select t.ok('muvozanatli amal qabul qilinadi', true);
select t.fails('muvozanatsiz amal rad etiladi', '23514', $$insert into pay.ledger_entry(operation_id, account_id, delta_amount) values (t.id(2), t.id(1), 100)$$);
select t.fails('buxgalteriya yozuvi o''zgarmaydi', '23000', $$update pay.ledger_entry set delta_amount = 1$$);
select t.fails('buxgalteriya yozuvi o''chmaydi', '23000', $$delete from pay.ledger_entry$$);

-- 5. Game money
insert into game.wallet_entry(wallet_id, delta, balance_after, reason, idempotency_key) values (t.id(1), 10000, 0, 'mission', 'k1');
select t.ok('hamyon yozuvdan hisoblanadi', (select balance = 10000 from game.wallet where id = t.id(1)) and (select balance_after = 10000 from game.wallet_entry where idempotency_key = 'k1'));
select t.fails('qoldiqni to''g''ridan o''zgartirib bo''lmaydi', '23000', $$update game.wallet set balance = 999999 where id = t.id(1)$$);
select t.fails('qoldiq manfiy bo''lmaydi', '23514', $$insert into game.wallet_entry(wallet_id, delta, balance_after, reason, idempotency_key) values (t.id(1), -20000, 0, 'purchase', 'k2')$$);
select t.fails('bir amal ikki marta yozilmaydi', '23505', $$insert into game.wallet_entry(wallet_id, delta, balance_after, reason, idempotency_key) values (t.id(1), 10000, 0, 'mission', 'k1')$$);
select t.ok('rad etilgan amallar qoldiqqa ta''sir qilmadi', (select balance = 10000 from game.wallet where id = t.id(1)));

-- 6. Loot boxes
select t.fails('pulli quti 12+ bo''lolmaydi', '23514', $$insert into game.loot_box(code, name, age_mode, is_sold_for_money) values ('b0', '{"uz":"x"}', 'all', true)$$);
insert into game.loot_box(id, code, name, is_sold_for_money) values (t.id(1), 'b1', '{"uz":"Sandiq"}', true);
insert into game.loot_box_version(id, loot_box_id, version) values (t.id(1), t.id(1), 1);
update game.loot_box_version set table_hash = 'aaaa0001' where id = t.id(1);
select t.fails('bitta jadvalning ikki versiyasi bo''lmaydi', '23505', $$insert into game.loot_box_version(loot_box_id, version, table_hash) values (t.id(1), 2, 'aaaa0001')$$);
insert into game.loot_drop(id, box_version_id, coin_id, coin_amount, probability) values (t.id(1), t.id(1), t.id(1), 100, 0.7), (t.id(2), t.id(1), t.id(1), 5000, 0.2);
select t.fails('ehtimollar yig''indisi 1 bo''lmasa e''lon qilinmaydi', '23514', $$update game.loot_box_version set published_at = now() where id = t.id(1)$$);
select t.fails('e''lon qilinmagan quti ochilmaydi', '23514', $$insert into game.loot_opening(player_id, box_version_id, drop_id, server_seed_hash, roll) values (t.id(1), t.id(1), t.id(1), 'h', 0.1)$$);
insert into game.loot_drop(id, box_version_id, coin_id, coin_amount, probability) values (t.id(3), t.id(1), t.id(1), 90000, 0.1);
update game.loot_box_version set published_at = now() where id = t.id(1);
select t.fails('e''lon qilingan ehtimol o''zgarmaydi', '23000', $$update game.loot_drop set probability = 0.05 where id = t.id(3)$$);
insert into pay.sku(id, code, name, kind, loot_box_id, age_mode) values (t.id(1), 'box', '{"uz":"Sandiq"}', 'loot_box', t.id(1), 'adult');
insert into pay.purchase(id, account_id, number, currency_id, subtotal, total) values (t.id(1), t.id(1), 'X1', t.id(1), 1500000, 1500000), (t.id(2), t.id(2), 'X2', t.id(1), 1500000, 1500000);
insert into pay.order_item(id, purchase_id, sku_id, title, quantity, unit_price) values (t.id(1), t.id(1), t.id(1), '{"uz":"Sandiq"}', 1, 1500000), (t.id(2), t.id(2), t.id(1), '{"uz":"Sandiq"}', 1, 1500000);
select t.fails('yoshi tasdiqlanmagan pulli quti ocholmaydi', '23514', $$insert into game.loot_opening(player_id, box_version_id, drop_id, order_item_id, server_seed_hash, roll) values (t.id(1), t.id(1), t.id(1), t.id(1), 'h', 0.1)$$);
insert into iam.age_verification(account_id, method, is_adult, checked_at) values (t.id(1), 'self_declared', true, now());
select t.fails('o''zi aytgan yosh yetarli emas', '23514', $$insert into game.loot_opening(player_id, box_version_id, drop_id, order_item_id, server_seed_hash, roll) values (t.id(1), t.id(1), t.id(1), t.id(1), 'h', 0.1)$$);
insert into iam.age_verification(account_id, method, is_adult, checked_at) values (t.id(1), 'oneid', true, now());
insert into game.loot_opening(player_id, box_version_id, drop_id, order_item_id, server_seed_hash, roll) values (t.id(1), t.id(1), t.id(1), t.id(1), 'h', 0.1);
select t.ok('tasdiqlangan 18+ ochdi', (select count(*) = 1 from game.loot_opening));
insert into pay.spending_limit(account_id, scope, period, amount, set_by, active_from) values (t.id(1), 'loot_box', 'day', 2000000, 'system', now() - interval '1 day');
insert into pay.spending_counter(account_id, scope, period, period_start, spent) values (t.id(1), 'loot_box', 'day', current_date, 1000000);
select t.fails('kunlik xarajat chegarasi ishlaydi', '23514', $$update pay.purchase set state = 'awaiting_payment' where id = t.id(1)$$);
update pay.spending_counter set spent = 0;
update pay.purchase set state = 'awaiting_payment' where id = t.id(1);
select t.ok('chegara ichidagi xarid o''tadi', (select state = 'awaiting_payment' from pay.purchase where id = t.id(1)));

-- 7. Payments
insert into pay.provider(id, code, name, amount_unit, capabilities) values (t.id(1), 'payme', '{"uz":"Payme"}', 'tiyin', '{card}');
insert into pay.payment_event(provider_id, external_event_id, method, payload, signature_ok) values (t.id(1), 'e1', 'PerformTransaction', '{}', true);
select t.fails('provayder xabari ikki marta hisoblanmaydi', '23505', $$insert into pay.payment_event(provider_id, external_event_id, method, payload, signature_ok) values (t.id(1), 'e1', 'PerformTransaction', '{}', true)$$);
select t.fails('xarid summasi mos bo''lishi shart', '23514', $$insert into pay.purchase(account_id, number, currency_id, subtotal, discount, total) values (t.id(1), 'X9', t.id(1), 100, 10, 100)$$);

-- 8. Advertising and booking
select t.fails('meros hududida reklama yo''q', '23514', $$insert into biz.ad_slot(position, kind) values ('SRID=4326;POINTZ(66.975 39.655 700)', 'billboard')$$);
insert into biz.organisation(id, name, kind) values (t.id(1), '{"uz":"Choyxona"}', 'company');
insert into biz.category(id, code, name) values (t.id(1), 'cafe', '{"uz":"Kafe"}');
insert into biz.branch(id, organisation_id, category_id, name) values (t.id(1), t.id(1), t.id(1), '{"uz":"Choyxona"}');
insert into biz.ad_slot(id, position, kind) values (t.id(1), 'SRID=4326;POINTZ(69.28 41.31 450)', 'billboard');
insert into biz.ad_campaign(id, organisation_id, title, goal, budget, active) values (t.id(1), t.id(1), 'k', 'visits', 1, '[2027-01-01,2027-02-01)');
insert into biz.ad_creative(id, campaign_id, kind, title) values (t.id(1), t.id(1), 'billboard', '{"uz":"k"}');
insert into biz.ad_booking(slot_id, creative_id, period, price, share_percent) values (t.id(1), t.id(1), '[2027-01-01,2027-01-10)', 1, 60), (t.id(1), t.id(1), '[2027-01-05,2027-01-20)', 1, 40);
select t.fails('reklama joyi 100 foizdan oshmaydi', '23P01', $$insert into biz.ad_booking(slot_id, creative_id, period, price, share_percent) values (t.id(1), t.id(1), '[2027-01-06,2027-01-07)', 1, 10)$$);
insert into biz.resource(id, branch_id, name, kind) values (t.id(1), t.id(1), '{"uz":"1-stol"}', 'table');
insert into biz.booking(resource_id, account_id, period, state) values (t.id(1), t.id(1), '[2027-01-01 18:00+05,2027-01-01 20:00+05)', 'confirmed');
select t.fails('bitta stol ikki kishiga band qilinmaydi', '23P01', $$insert into biz.booking(resource_id, account_id, period) values (t.id(1), t.id(2), '[2027-01-01 19:00+05,2027-01-01 21:00+05)')$$);
insert into biz.booking(resource_id, account_id, period) values (t.id(1), t.id(2), '[2027-01-01 20:00+05,2027-01-01 21:00+05)');
select t.ok('ketma-ket vaqt qabul qilinadi', (select count(*) = 2 from biz.booking));

-- 9. Voice and moderation
insert into asset.file(id, storage_key, bucket, mime, bytes, sha256, residency) values (t.id(1), 'v1', 'voice', 'audio/ogg', 1, 'x', 'uzbekistan_only');
insert into social.report(id, reporter_id, subject, category) values (t.id(1), t.id(1), 'voice', 'insult');
select t.fails('shikoyatga 500 tadan ortiq satr yozilmaydi', '23514', $$update social.report set heard = (select jsonb_agg(n) from generate_series(1, 501) n) where id = t.id(1)$$);
select t.fails('ovoz parchasi 60 soniyadan oshmaydi', '23514', $$insert into social.voice_clip(report_id, file_id, speaker_id, duration_s, recorded_at, delete_after) values (t.id(1), t.id(1), t.id(2), 90, now(), now() + interval '10 days')$$);
select t.fails('ovoz parchasi 30 kundan ortiq saqlanmaydi', '23514', $$insert into social.voice_clip(report_id, file_id, speaker_id, duration_s, recorded_at, delete_after) values (t.id(1), t.id(1), t.id(2), 50, now(), now() + interval '90 days')$$);

-- 10. Partitions
insert into social.channel(id, kind, age_mode) values (t.id(1), 'nearby', 'teen');
insert into social.message(channel_id, sender_id, body) values (t.id(1), t.id(1), 'Salom');
insert into ops.analytics_event(session_hash, name, at) values ('s', 'start', now());
insert into iam.audit(action, subject_kind) values ('login', 'account');
select t.ok('bo''lingan jadvallarga yozildi', (select count(*) = 1 from social.message) and (select count(*) = 1 from ops.analytics_event));
select t.fails('audit jurnali o''zgarmaydi', '23000', $$update iam.audit set action = 'x'$$);

-- 11. Game ownership of any building
insert into game.property(building_id, kind, price, owner_player_id) values (t.id(1), 'home', 100, t.id(1));
select t.fails('bitta mulk ikki marta sotilmaydi', '23505', $$insert into game.property(building_id, kind, price, owner_player_id) values (t.id(1), 'home', 100, t.id(2))$$);
insert into game.property(building_id, kind, price, slot_no) values (t.id(1), 'shop', 100, 1);
select t.ok('bitta binoda bir nechta mulk bo''ladi', (select count(*) = 2 from game.property));
select t.fails('baho bitta narsaga beriladi', '23514', $$insert into biz.review(account_id, stars) values (t.id(1), 5)$$);

-- 13. AI: models, cost journal, prompts
insert into core.language(id, code, name, script) values (t.id(2), 'en', '{"uz":"Inglizcha"}', 'latin');
insert into ai.provider(id, code, name, kind, sends_data_abroad) values (t.id(1), 'bulut', 'Bulut', 'cloud', true), (t.id(2), 'mahalliy', 'Mahalliy', 'local', false);
select t.fails('o''z serverimizdagi AI chet elga ma''lumot yubormaydi', '23514', $$insert into ai.provider(code, name, kind) values ('x', 'x', 'local')$$);
insert into ai.model(id, provider_id, code, name, task, modalities) values (t.id(1), t.id(1), 'chat', 'Chat', 'text', '{text}'), (t.id(2), t.id(2), 'matn-vektor', 'Matn', 'embedding', '{text}'), (t.id(3), t.id(2), 'rasm-vektor', 'Rasm', 'embedding', '{image}');
insert into ai.model_version(id, model_id, version, dimensions, is_current) values (t.id(1), t.id(1), '1', null, true), (t.id(2), t.id(2), '1', 1024, true), (t.id(3), t.id(3), '1', 768, true);
select t.fails('modelda bitta joriy versiya', '23505', $$insert into ai.model_version(model_id, version, is_current) values (t.id(1), '2', true)$$);
insert into ai.call(id, account_id, model_version_id, task, input_hash, input_summary, tokens_in, tokens_out, cost_usd, state)
  values (t.id(1), t.id(1), t.id(1), 'text', sha256('a'), 'Registon haqida', 1000, 200, 0.006, 'ok'), (t.id(2), t.id(1), t.id(1), 'text', sha256('b'), 'Chorsu', 500, 100, 0.003, 'ok'), (t.id(3), null, t.id(1), 'text', sha256('c'), null, 10, 10, 0.001, 'ok');
select t.ok('kunlik AI sarfi o''zi yig''iladi', (select count(*) = 1 and sum(calls) = 2 and sum(tokens_in) = 1500 and sum(cost_usd) = 0.009 from ai.usage_day), (select string_agg(cost_usd::text, ',') from ai.usage_day));
select t.fails('AI xarajati o''zgarmaydi', '23000', $$update ai.call set cost_usd = 0 where id = t.id(1)$$);
select t.fails('AI xarajati o''chmaydi', '23000', $$delete from ai.call where id = t.id(1)$$);
select t.fails('AI yozuvi boshqa odamga o''tkazilmaydi', '23000', $$update ai.call set account_id = t.id(2) where id = t.id(1)$$);
update ai.call set account_id = null, input_summary = null where id = t.id(1);
select t.ok('shaxsiy ma''lumot o''chadi, xarajat qoladi', (select account_id is null and cost_usd = 0.006 from ai.call where id = t.id(1)));
select t.fails('xesh 32 bayt', '23514', $$insert into ai.call(model_version_id, task, input_hash, state) values (t.id(1), 'text', '\x00', 'ok')$$);
insert into ai.route(id, code, name, task) values (t.id(1), 'suhbat', 'Suhbat', 'text');
insert into ai.prompt(id, code, name, route_id) values (t.id(1), 'gid', 'Gid', t.id(1));
insert into ai.prompt_version(id, prompt_id, number, user_text) values (t.id(1), t.id(1), 1, 'Salom {{ism}}');
update ai.prompt_version set user_text = 'Assalomu alaykum {{ism}}' where id = t.id(1);
update ai.prompt_version set published_at = now() where id = t.id(1);
select t.fails('e''lon qilingan andoza o''zgarmaydi', '23000', $$update ai.prompt_version set user_text = 'x' where id = t.id(1)$$);
select t.fails('e''lon qilingan andoza o''chmaydi', '23000', $$delete from ai.prompt_version where id = t.id(1)$$);
update ai.prompt_version set retired_at = now() where id = t.id(1);
select t.ok('e''lon qilingan andoza iste''moldan chiqariladi', (select retired_at is not null from ai.prompt_version where id = t.id(1)));

-- 14. Translation memory
insert into ai.translation(id, source_hash, source_language_id, target_language_id, source_text, target_text) values (t.id(1), sha256('choyxona'), t.id(1), t.id(2), 'choyxona', 'teahouse');
select t.fails('bir matn ikki marta tarjima qilinmaydi', '23505', $$insert into ai.translation(source_hash, source_language_id, target_language_id, source_text, target_text) values (sha256('choyxona'), t.id(1), t.id(2), 'choyxona', 'tea house')$$);
select t.fails('tildan o''ziga tarjima yo''q', '23514', $$insert into ai.translation(source_hash, source_language_id, target_language_id, source_text, target_text) values (sha256('q'), t.id(1), t.id(1), 'q', 'q')$$);
select t.fails('natijasiz tarjima ishi tugamaydi', '23514', $$insert into ai.translation_job(target_table, target_id, target_column, source_language_id, target_language_id, state) values ('geo.poi', t.id(1), 'name', t.id(1), t.id(2), 'done')$$);

-- 15. Vector search
insert into ai.text_embedding(feature_id, source_kind, source_id, language_id, chunk_text, text_hash, model_version_id, embedding)
  select t.id(n), 'feature', t.id(n), t.id(1), 'matn ' || n, sha256(n::text::bytea), t.id(2), (select array_agg(case when i = n then 1 else 0.01 end order by i)::vector from generate_series(1, 1024) i) from generate_series(1, 6) n;
select t.ok('ma''no bo''yicha eng yaqin matn topiladi', (select chunk_text = 'matn 4' from ai.text_embedding order by embedding <=> (select array_agg(case when i = 4 then 0.9 else 0.02 end order by i)::vector from generate_series(1, 1024) i) limit 1));
select t.fails('boshqa uzunlikdagi vektor kirmaydi', '22000', $$insert into ai.text_embedding(source_kind, source_id, language_id, chunk_text, text_hash, model_version_id, embedding) values ('feature', t.id(1), t.id(2), 'x', sha256('x'), t.id(2), array_fill(0.1::real, array[768])::vector)$$);
select t.fails('vektor boshqa modelniki bo''lmaydi', '23514', $$insert into ai.text_embedding(source_kind, source_id, language_id, chunk_text, text_hash, model_version_id, embedding) values ('feature', t.id(1), t.id(2), 'x', sha256('x'), t.id(3), array_fill(0.1::real, array[1024])::vector)$$);
select t.ok('vektor indekslari bor', (select count(*) = 2 from pg_indexes where schemaname = 'ai' and indexdef like '%hnsw%'));

-- 16. Offline packs
insert into asset.signing_key(id, code, public_key) values (t.id(1), 'k1', sha256('k1')), (t.id(2), 'k2', sha256('k2'));
update asset.signing_key set revoked_at = now() where id = t.id(2);
select t.fails('shahar paketi hududsiz bo''lmaydi', '23514', $$insert into asset.offline_pack(code, name, kind) values ('x', '{"uz":"x"}', 'city')$$);
insert into asset.offline_pack(id, code, name, kind, admin_unit_id) values (t.id(1), 'samarqand', '{"uz":"Samarqand"}', 'city', t.id(2));
insert into asset.offline_pack_version(id, pack_id, number, bytes, file_count, manifest_file_id, manifest_sha256) values (t.id(1), t.id(1), 1, 100, 1, t.id(1), sha256('m'));
select t.fails('imzosiz paket e''lon qilinmaydi', '23514', $$with f as (insert into asset.offline_pack_file(version_id, file_id, path, tier) values (t.id(1), t.id(1), 'a.glb', 1)) select 1; update asset.offline_pack_version set published_at = now() where id = t.id(1)$$);
update asset.offline_pack_version set signing_key_id = t.id(1), signature = sha512('s') where id = t.id(1);
select t.fails('fayli yetishmagan paket e''lon qilinmaydi', '23514', $$update asset.offline_pack_version set published_at = now() where id = t.id(1)$$);
insert into asset.offline_pack_file(version_id, file_id, path, tier) values (t.id(1), t.id(1), 'a.glb', 1);
select t.fails('bekor qilingan kalit bilan e''lon qilinmaydi', '23514', $$update asset.offline_pack_version set signing_key_id = t.id(2), published_at = now() where id = t.id(1)$$);
update asset.offline_pack_version set published_at = now() where id = t.id(1);
select t.ok('to''liq va imzolangan paket e''lon qilinadi', (select published_at is not null from asset.offline_pack_version where id = t.id(1)));
select t.fails('e''lon qilingan paket o''zgarmaydi', '23000', $$update asset.offline_pack_version set bytes = 1 where id = t.id(1)$$);
select t.fails('e''lon qilingan paket fayli o''chmaydi', '23000', $$delete from asset.offline_pack_file where version_id = t.id(1)$$);
insert into asset.offline_download(version_id, account_id) values (t.id(1), t.id(1));

-- 17. Notifications and quiet hours
insert into iam.notification_topic(id, code, name, is_critical) values (t.id(1), 'dostlar', '{"uz":"Do''stlar"}', false), (t.id(2), 'xavfsizlik', '{"uz":"Xavfsizlik"}', true);
insert into iam.notification(id, account_id, topic_id, title) values (t.id(1), t.id(1), t.id(1), '{"uz":"Yangi do''st"}'), (t.id(2), t.id(1), t.id(2), '{"uz":"Yangi kirish"}');
insert into iam.quiet_hours(account_id) values (t.id(1));
select t.fails('noma''lum vaqt mintaqasi', '22023', $$insert into iam.quiet_hours(account_id, time_zone) values (t.id(2), 'Mars/Olympus')$$);
select t.ok('tinch soat: 23:30 dan ertalab 08:00 gacha', iam.quiet_until(t.id(1), '2027-01-04 23:30+05') = '2027-01-05 08:00+05');
select t.ok('tinch soat: tunda 03:00', iam.quiet_until(t.id(1), '2027-01-05 03:00+05') = '2027-01-05 08:00+05');
select t.ok('tinch soat: 08:00 da tugaydi', iam.quiet_until(t.id(1), '2027-01-05 08:00+05') is null and iam.quiet_until(t.id(1), '2027-01-05 14:00+05') is null);
update iam.quiet_hours set weekdays = '{5}';
select t.ok('tinch soat: faqat juma kechasi', iam.quiet_until(t.id(1), '2027-01-09 02:00+05') = '2027-01-09 08:00+05' and iam.quiet_until(t.id(1), '2027-01-08 02:00+05') is null);
update iam.quiet_hours set weekdays = '{1,2,3,4,5,6,7}';
insert into iam.notification_delivery(id, queued_at, notification_id, channel) values (t.id(1), '2027-01-04 23:30+05', t.id(1), 'push'), (t.id(2), '2027-01-04 23:30+05', t.id(2), 'push'), (t.id(3), '2027-01-05 12:00+05', t.id(1), 'push');
select t.ok('oddiy xabar tinch soatda kutadi', (select state = 'held' and hold_until = '2027-01-05 08:00+05' from iam.notification_delivery where id = t.id(1)));
select t.ok('muhim xabar darhol ketadi', (select state = 'queued' and hold_until is null from iam.notification_delivery where id = t.id(2)));
select t.ok('kunduzi xabar darhol ketadi', (select state = 'queued' from iam.notification_delivery where id = t.id(3)));
insert into iam.notification_preference(account_id, topic_id, channel, is_enabled) values (t.id(1), t.id(1), 'sms', false);
select t.fails('o''chirilgan yo''l bilan yuborilmaydi', '23514', $$insert into iam.notification_delivery(notification_id, channel) values (t.id(1), 'sms')$$);
select t.fails('muhim xabarni o''chirib bo''lmaydi', '23514', $$insert into iam.notification_preference(account_id, topic_id, channel, is_enabled) values (t.id(1), t.id(2), 'sms', false)$$);
select t.fails('noma''lum yuborish yo''li', '23514', $$insert into iam.notification_template(topic_id, code, channels) values (t.id(1), 'x', '{faks}')$$);

-- 18. Two-step login
insert into iam.session(id, account_id, refresh_hash, expires_at) values (t.id(1), t.id(1), 'h1', now() + interval '1 day'), (t.id(2), t.id(2), 'h2', now() + interval '1 day');
insert into iam.permission(id, code, name, mfa_within) values (t.id(1), 'pay.refund', '{"uz":"Pul qaytarish"}', '5 minutes'), (t.id(2), 'poi.edit', '{"uz":"Joy tahriri"}', null) on conflict (code) do nothing;
select t.fails('kalitsiz kod ilovasi saqlanmaydi', '23514', $$insert into iam.mfa_method(account_id, kind) values (t.id(1), 'totp')$$);
insert into iam.mfa_method(id, account_id, kind, state, secret_encrypted, enrolled_at) values (t.id(1), t.id(1), 'totp', 'active', '\x01', now()), (t.id(2), t.id(2), 'totp', 'active', '\x02', now());
select t.ok('tasdiqsiz seansda pul qaytarilmaydi, oddiy amal mumkin', not iam.mfa_ok(t.id(1), 'pay.refund') and iam.mfa_ok(t.id(1), 'poi.edit'));
insert into iam.mfa_challenge(id, account_id, session_id, purpose) values (t.id(1), t.id(1), t.id(1), 'payment');
select t.fails('birovning usuli bilan tasdiqlab bo''lmaydi', '23514', $$update iam.mfa_challenge set completed_at = now(), method_id = t.id(2) where id = t.id(1)$$);
select t.fails('birovning seansi tasdiqlanmaydi', '23514', $$insert into iam.mfa_challenge(account_id, session_id, purpose) values (t.id(1), t.id(2), 'login')$$);
select t.fails('muddati o''tgan tasdiq', '23514', $$update iam.mfa_challenge set completed_at = now() + interval '10 minutes', method_id = t.id(1) where id = t.id(1)$$);
update iam.mfa_challenge set completed_at = now(), method_id = t.id(1) where id = t.id(1);
select t.ok('tasdiqdan keyin amal ochiladi', iam.mfa_ok(t.id(1), 'pay.refund'));
select t.fails('tasdiq qayta ishlatilmaydi', '23000', $$update iam.mfa_challenge set completed_at = now() where id = t.id(1)$$);
update iam.session set mfa_at = now() - interval '6 minutes' where id = t.id(1);
select t.ok('eskirgan tasdiq yetarli emas', not iam.mfa_ok(t.id(1), 'pay.refund'));
insert into iam.mfa_backup_code(id, account_id, code_hash) values (t.id(1), t.id(1), sha256('kod'));
update iam.mfa_backup_code set used_at = now();
select t.fails('zaxira kod ikki marta ishlamaydi', '23000', $$update iam.mfa_backup_code set used_at = null$$);

-- 19. Events
insert into ops.event_type(id, code, name) values (t.id(1), 'building.updated.v1', '{"uz":"Bino yangilandi"}');
select t.fails('voqea nomi qoidasi', '23514', $$insert into ops.event_type(code, name) values ('BuildingUpdated', '{"uz":"x"}')$$);
select t.fails('ro''yxatda yo''q voqea yozilmaydi', '23514', $$select ops.emit_event('x.y.v1', 'building', t.id(1), '{}')$$);
select ops.emit_event('building.updated.v1', 'building', t.id(n), jsonb_build_object('n', n)) from generate_series(1, 3) n \g /dev/null
select t.ok('ishchi ikkita voqea oladi', (select count(*) = 2 from ops.claim_events(2)));
select t.ok('ikkinchi ishchi faqat qolganini oladi', (select count(*) = 1 from ops.claim_events(5)));
select t.ok('band voqea qayta berilmaydi', (select count(*) = 0 from ops.claim_events(5)));
select ops.finish_event(id) from ops.event_outbox where subject_id = t.id(1) \g /dev/null
select t.ok('yuborilgan voqea tarixga o''tdi', (select count(*) = 2 from ops.event_outbox) and (select count(*) = 1 from ops.event_log where subject_id = t.id(1) and payload = '{"n": 1}'));
select ops.fail_event(id, 'ulanmadi') from ops.event_outbox where subject_id = t.id(2) \g /dev/null
select t.ok('xato voqea keyinroq qayta uriniladi', (select run_after > now() + interval '15 seconds' and locked_until is null and last_error = 'ulanmadi' from ops.event_outbox where subject_id = t.id(2)));
select t.fails('voqealar tarixi o''zgarmaydi', '23000', $$delete from ops.event_log$$);

-- 20. AR
insert into tour.ar_challenge(id, code, feature_id, title, clue, kind, difficulty, position, time_limit_s, answer) values (t.id(1), 'registon-1', t.id(6), '{"uz":"Sherdor"}', '{"uz":"Quyoshli sherni toping"}', 'object_hunt', 'easy', 'SRID=4326;POINTZ(66.975 39.6548 700)', 600, '{"tile":"sher"}');
select t.fails('AR topshiriq uzoqdan bajarilmaydi', '23514', $$insert into tour.ar_challenge_run(challenge_id, account_id, location, duration_s, score) values (t.id(1), t.id(1), 'SRID=4326;POINT(69.28 41.31)', 60, 100)$$);
select t.fails('AR topshiriq vaqti cheklangan', '23514', $$insert into tour.ar_challenge_run(challenge_id, account_id, location, duration_s, score) values (t.id(1), t.id(1), 'SRID=4326;POINT(66.9751 39.6548)', 900, 100)$$);
insert into tour.ar_challenge_run(challenge_id, account_id, location, duration_s, score) values (t.id(1), t.id(1), 'SRID=4326;POINT(66.9751 39.6548)', 60, 100);
select t.fails('AR mukofoti bir marta', '23505', $$insert into tour.ar_challenge_run(challenge_id, account_id, location, duration_s, score) values (t.id(1), t.id(1), 'SRID=4326;POINT(66.9751 39.6548)', 60, 100)$$);
select t.fails('tiklangan ko''rinish taxminsiz ko''rsatilmaydi', '23514', $$insert into tour.ar_overlay(feature_id, kind, title) values (t.id(6), 'reconstruction', '{"uz":"x"}')$$);
select t.fails('guruh AR sayohati kodsiz ochilmaydi', '23514', $$insert into tour.ar_session(host_id, kind, max_members) values (t.id(1), 'group', 2)$$);
insert into tour.ar_session(id, host_id, kind, join_code, max_members) values (t.id(1), t.id(1), 'group', 'ABC123', 2);
insert into tour.ar_session_member(session_id, account_id) values (t.id(1), t.id(1)), (t.id(1), t.id(2));
select t.fails('AR guruhiga ortiqcha odam sig''maydi', '23514', $$insert into tour.ar_session_member(session_id, account_id) values (t.id(1), t.id(3))$$);

-- 12. Comments: every table is described in Uzbek
select t.ok('har jadvalda izoh bor', count(*) = 0, coalesce(string_agg(n.nspname || '.' || c.relname, ', '), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and not c.relispartition and n.nspname in ('core','pipe','geo','bld','asset','capture','road','twin','hrt','tour','biz','pay','iam','game','social','ops','ai')
    and obj_description(c.oid, 'pg_class') is null;

select case when ok then 'PASSED ' else 'FAILED ' end || name || case when ok and detail not like '%/%' then '' else ' | ' || detail end from t.result order by ok, n;
select 'JAMI ' || count(*) || ', o''tdi ' || count(*) filter (where ok) || ', yiqildi ' || count(*) filter (where not ok) from t.result;
rollback;
