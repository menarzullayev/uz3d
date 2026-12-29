-- Rules that plain constraints cannot express. Applied after schema.sql.

-- Search key: one form for every Uzbek alphabet (new, current Latin, Cyrillic), all apostrophe variants removed.
create function core.search_key(value text) returns text language sql immutable strict parallel safe as $$
  select trim(regexp_replace(replace(replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(normalize(value)),
        'ш','sh'),'щ','sh'),'ч','ch'),'ю','yu'),'я','ya'),'ё','yo'),'ц','ts'),'ж','j'),'ў','o'),'ғ','g'),'ş','sh'),'ç','ch'),
      'öğабвгдезийклмнопрстуфхыэқҳъь' || 'ʻʼ‘’`´''ʹ',
      'ogabvgdeziyklmnoprstufxieqh'),
    'ye', 'e'), 'ts', 's'),  -- Cyrillic е and ц are written both ways in Latin
    '\s+', ' ', 'g'))
$$;
comment on function core.search_key(text) is 'Qidiruv kaliti: kirill va lotin bir xil ko''rinishga keladi, apostroflar olib tashlanadi';

-- updated_at
create function core.touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
do $$
declare r record;
begin
  for r in select c.table_schema s, c.table_name t from information_schema.columns c
           join information_schema.tables t using (table_schema, table_name)
           where c.column_name = 'updated_at' and t.table_type = 'BASE TABLE'
             and c.table_schema in ('core','pipe','geo','bld','asset','capture','road','twin','hrt','tour','biz','pay','iam','game','social','ops','ai') loop
    execute format('create trigger touch before update on %I.%I for each row execute function core.touch()', r.s, r.t);
  end loop;
end $$;

-- Append-only journals
create function core.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% jadvali faqat qo''shiladi, o''zgartirilmaydi', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
end $$;
create trigger append_only before update or delete on iam.audit for each row execute function core.forbid_change();
create trigger append_only before update or delete on pay.ledger_entry for each row execute function core.forbid_change();
create trigger append_only before update or delete on game.wallet_entry for each row execute function core.forbid_change();

-- Real money: every operation must balance to zero at commit
create function pay.check_operation() returns trigger language plpgsql as $$
declare total numeric;
begin
  select sum(delta_amount) into total from pay.ledger_entry where operation_id = new.operation_id;
  if total <> 0 then
    raise exception 'Buxgalteriya amali % muvozanatda emas: %', new.operation_id, total using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger balanced after insert on pay.ledger_entry deferrable initially deferred
  for each row execute function pay.check_operation();

-- Game money: the balance changes only through journal entries
create function game.apply_wallet_entry() returns trigger language plpgsql as $$
begin
  perform set_config('game.wallet_entry', 'on', true);
  update game.wallet set balance = balance + new.delta where id = new.wallet_id returning balance into new.balance_after;
  perform set_config('game.wallet_entry', 'off', true);
  return new;
end $$;
create trigger apply before insert on game.wallet_entry for each row execute function game.apply_wallet_entry();
create function game.guard_wallet() returns trigger language plpgsql as $$
begin
  if new.balance <> (case when tg_op = 'INSERT' then 0 else old.balance end)
     and coalesce(current_setting('game.wallet_entry', true), 'off') <> 'on' then
    raise exception 'Hamyon qoldig''i faqat wallet_entry orqali o''zgaradi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger guard before insert or update of balance on game.wallet for each row execute function game.guard_wallet();

-- Loot boxes: published odds add up to 1 and never change; paid opening only for verified adults
create function game.check_publish() returns trigger language plpgsql as $$
declare total numeric;
begin
  if old.published_at is not null then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  if new.published_at is not null then
    select coalesce(sum(probability), 0) into total from game.loot_drop where box_version_id = new.id;
    if total <> 1 then
      raise exception 'Ehtimollar yig''indisi 1 bo''lishi kerak, hozir %', total using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger publish before update on game.loot_box_version for each row execute function game.check_publish();
create function game.guard_drop() returns trigger language plpgsql as $$
begin
  -- the one thing written later: the whole weight of a drop published before weights were kept
  if tg_op = 'UPDATE' and old.weight is null and to_jsonb(new) - 'weight' = to_jsonb(old) - 'weight' then
    return new;
  end if;
  if exists (select from game.loot_box_version v where v.published_at is not null
             and v.id in (coalesce(new.box_version_id, old.box_version_id), coalesce(old.box_version_id, new.box_version_id))) then
    raise exception 'E''lon qilingan ehtimollar o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on game.loot_drop for each row execute function game.guard_drop();
create function game.check_opening() returns trigger language plpgsql as $$
begin
  if not exists (select from game.loot_box_version v join game.loot_drop d on d.box_version_id = v.id
                 where v.id = new.box_version_id and d.id = new.drop_id and v.published_at is not null) then
    raise exception 'Quti versiyasi e''lon qilinmagan yoki natija shu qutidan emas' using errcode = 'check_violation';
  end if;
  if new.order_item_id is not null and not exists (
      select from game.player p join iam.age_verification a on a.account_id = p.account_id
      where p.id = new.player_id and a.is_adult and a.method <> 'self_declared' and (a.expires_at is null or a.expires_at > now())) then
    raise exception 'Pulli quti faqat yoshi tasdiqlangan 18+ foydalanuvchiga' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger allowed before insert on game.loot_opening for each row execute function game.check_opening();
create function game.guard_opening() returns trigger language plpgsql as $$
begin
  -- added only, but for the one thing written later: which payment an opening of before was of
  if tg_op = 'UPDATE' and old.wallet_entry_id is null
     and to_jsonb(new) - 'wallet_entry_id' = to_jsonb(old) - 'wallet_entry_id' then
    return new;
  end if;
  raise exception '% jadvali faqat qo''shiladi, o''zgartirilmaydi', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
end $$;
create trigger append_only before update or delete on game.loot_opening for each row execute function game.guard_opening();
create function game.check_opening_payment() returns trigger language plpgsql as $$
begin
  if new.wallet_entry_id is not null and not exists (
      select from game.wallet_entry e join game.wallet w on w.id = e.wallet_id
      where e.id = new.wallet_entry_id and w.player_id = new.player_id) then
    raise exception 'To''lov shu o''yinchiniki emas' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger payment before insert or update of wallet_entry_id on game.loot_opening for each row execute function game.check_opening_payment();

-- Spending limits are checked when a purchase goes to payment
create function pay.check_limit() returns trigger language plpgsql as $$
declare
  lim record;
  boxes bigint;
  spent_now bigint;
  start_day date;
begin
  if new.state <> 'awaiting_payment' or old.state = 'awaiting_payment' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.account_id::text, 0));
  select coalesce(sum(round(i.quantity * i.unit_price)), 0) into boxes
    from pay.order_item i join pay.sku s on s.id = i.sku_id where i.purchase_id = new.id and s.kind = 'loot_box';
  for lim in select scope, period, min(amount) as amount from pay.spending_limit
             where account_id = new.account_id and active_from <= now() group by scope, period loop
    start_day := date_trunc(lim.period, now())::date;
    select coalesce(sum(spent), 0) into spent_now from pay.spending_counter
      where account_id = new.account_id and scope = lim.scope and period = lim.period and period_start = start_day;
    if spent_now + (case when lim.scope = 'loot_box' then boxes else new.total end) > lim.amount then
      raise exception 'Xarajat chegarasi oshdi: %, %', lim.scope, lim.period using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end $$;
create trigger spending_limit before update of state on pay.purchase for each row execute function pay.check_limit();

-- No advertising on heritage objects or inside their core protection zone
create function biz.check_ad_place() returns trigger language plpgsql as $$
begin
  if exists (select from hrt.heritage_object h where h.feature_id = new.feature_id)
     or exists (select from hrt.protection_zone z where z.kind = 'core' and st_intersects(z.shape, st_force2d(new.position))) then
    raise exception 'Meros obyektida reklama joyi ochilmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger ad_place before insert or update of feature_id, position on biz.ad_slot for each row execute function biz.check_ad_place();

-- One slot is never sold above 100 percent for the same moment
create function biz.check_ad_share() returns trigger language plpgsql as $$
declare used int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.slot_id::text, 1));
  select coalesce(max(total), 0) into used from (
    select sum(b2.share_percent) as total
    from biz.ad_booking b1 join biz.ad_booking b2 on b2.slot_id = b1.slot_id and b2.period @> lower(b1.period) and b2.id <> new.id
    where b1.slot_id = new.slot_id and b1.id <> new.id and b1.period && new.period group by b1.id) s;
  if used + new.share_percent > 100 then
    raise exception 'Reklama joyi bu vaqtda band: % + %', used, new.share_percent using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;
create trigger ad_share before insert or update on biz.ad_booking for each row execute function biz.check_ad_share();

-- A bookable resource with capacity 1 cannot be booked twice for the same time
create function biz.check_booking() returns trigger language plpgsql as $$
declare cap int; used int;
begin
  if new.state in ('cancelled', 'no_show') then
    return new;
  end if;
  select capacity into cap from biz.resource where id = new.resource_id for update;
  select count(*) into used from biz.booking where resource_id = new.resource_id and id <> new.id
    and state in ('pending', 'confirmed') and period && new.period;
  if used >= cap then
    raise exception 'Bu vaqt band' using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;
create trigger free_slot before insert or update on biz.booking for each row execute function biz.check_booking();

-- Published versions are frozen: later only retired_at may change
create function core.guard_published() returns trigger language plpgsql as $$
declare free constant text[] := '{retired_at,updated_at}';
begin
  if old.published_at is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or to_jsonb(new) - free <> to_jsonb(old) - free then
    raise exception 'E''lon qilingan versiya o''zgarmaydi: %', tg_table_schema || '.' || tg_table_name using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger published before update or delete on ai.prompt_version for each row execute function core.guard_published();
create trigger published before update or delete on iam.notification_template_version for each row execute function core.guard_published();
create trigger published before update or delete on asset.offline_pack_version for each row execute function core.guard_published();

-- AI: one current version per model, one stored translation per text and author kind
create unique index model_version_current on ai.model_version (model_id) where is_current;
create unique index translation_once on ai.translation (source_hash, source_language_id, target_language_id, model_version_id) nulls not distinct;
create index translation_similar on ai.translation using gin (source_text gin_trgm_ops);

-- AI spending journal: cost and tokens never change; the person and the texts may only be erased (data deletion request)
create function ai.guard_call() returns trigger language plpgsql as $$
declare erasable constant text[] := '{account_id,input_summary,output_text,output}';
begin
  if tg_op = 'DELETE' or to_jsonb(new) - erasable <> to_jsonb(old) - erasable
     or (new.account_id is not null and new.account_id is distinct from old.account_id)
     or (new.input_summary is not null and new.input_summary is distinct from old.input_summary)
     or (new.output_text is not null and new.output_text is distinct from old.output_text)
     or (new.output is not null and new.output is distinct from old.output) then
    raise exception 'AI xarajati yozuvi o''zgarmaydi, faqat shaxsiy ma''lumot o''chiriladi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger guard before update or delete on ai.call for each row execute function ai.guard_call();
create function ai.count_call() returns trigger language plpgsql as $$
begin
  insert into ai.usage_day as u (account_id, model_id, day, tokens_in, tokens_out, calls, cost_usd)
    select new.account_id, v.model_id, (new.at at time zone 'Asia/Tashkent')::date, new.tokens_in, new.tokens_out, 1, new.cost_usd
    from ai.model_version v where v.id = new.model_version_id
  on conflict (account_id, model_id, day) do update set tokens_in = u.tokens_in + excluded.tokens_in, tokens_out = u.tokens_out + excluded.tokens_out,
    calls = u.calls + 1, cost_usd = u.cost_usd + excluded.cost_usd;
  return null;
end $$;
create trigger count_usage after insert on ai.call for each row when (new.account_id is not null) execute function ai.count_call();

-- Vectors of a model with another length or purpose would silently spoil the search
create function ai.check_embedding() returns trigger language plpgsql as $$
begin
  if not exists (select from ai.model_version v join ai.model m on m.id = v.model_id
                 where v.id = new.model_version_id and m.task = 'embedding' and v.dimensions = vector_dims(new.embedding)) then
    raise exception 'Vektor uzunligi % bu modelga mos emas', vector_dims(new.embedding) using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger model_fits before insert or update on ai.text_embedding for each row execute function ai.check_embedding();
create trigger model_fits before insert or update on ai.image_embedding for each row execute function ai.check_embedding();

-- Offline packs: published only complete and signed with a valid key; files of a published version are frozen
create function asset.check_pack_publish() returns trigger language plpgsql as $$
declare files int;
begin
  if new.published_at is null or (tg_op = 'UPDATE' and old.published_at is not null) then
    return new;
  end if;
  select count(*) into files from asset.offline_pack_file where version_id = new.id;
  if files = 0 or files <> new.file_count then
    raise exception 'Paketda % fayl bor, % bo''lishi kerak', files, new.file_count using errcode = 'check_violation';
  end if;
  if exists (select from asset.signing_key k where k.id = new.signing_key_id and (k.revoked_at <= now() or k.valid_from > now())) then
    raise exception 'Imzo kaliti amal qilmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger publish before insert or update on asset.offline_pack_version for each row execute function asset.check_pack_publish();
create function asset.guard_pack_file() returns trigger language plpgsql as $$
begin
  if exists (select from asset.offline_pack_version v where v.published_at is not null
             and v.id in (coalesce(new.version_id, old.version_id), coalesce(old.version_id, new.version_id))) then
    raise exception 'E''lon qilingan paket fayllari o''zgarmaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on asset.offline_pack_file for each row execute function asset.guard_pack_file();

-- Notifications: critical topics cannot be switched off
create function iam.guard_preference() returns trigger language plpgsql as $$
begin
  if not new.is_enabled and exists (select from iam.notification_topic t where t.id = new.topic_id and t.is_critical) then
    raise exception 'Muhim xabarnomani o''chirib bo''lmaydi' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger critical before insert or update on iam.notification_preference for each row execute function iam.guard_preference();

-- End of the quiet period that covers the moment, or null. A period such as 22:00-08:00 belongs to the day it starts
create function iam.quiet_until(account uuid, moment timestamptz) returns timestamptz language sql stable as $$
  select max((d.day + q.ends_at + case when q.ends_at < q.starts_at then interval '1 day' else interval '0' end) at time zone q.time_zone)
  from iam.quiet_hours q
  cross join lateral (select moment at time zone q.time_zone as local) l
  cross join lateral (values (l.local::date), (l.local::date - 1)) d(day)
  where q.account_id = account and q.is_enabled and extract(isodow from d.day)::int = any(q.weekdays)
    and l.local >= d.day + q.starts_at
    and l.local < d.day + q.ends_at + case when q.ends_at < q.starts_at then interval '1 day' else interval '0' end
$$;
comment on function iam.quiet_until(uuid, timestamptz) is 'Tinch soat tugaydigan vaqt, tinch soat bo''lmasa bo''sh';
create function iam.check_time_zone() returns trigger language plpgsql as $$
begin
  perform now() at time zone new.time_zone;  -- unknown zone raises 22023
  return new;
end $$;
create trigger known_zone before insert or update of time_zone on iam.quiet_hours for each row execute function iam.check_time_zone();

-- A delivery respects the person's choice and quiet hours; in-app messages are silent and always stored
create function iam.plan_delivery() returns trigger language plpgsql as $$
declare
  who uuid;
  topic record;
  allowed boolean;
begin
  if new.channel = 'in_app' then
    return new;
  end if;
  select n.account_id into who from iam.notification n where n.id = new.notification_id;
  select t.id, t.is_critical, t.is_on_by_default into topic
    from iam.notification n join iam.notification_topic t on t.id = n.topic_id where n.id = new.notification_id;
  if topic.id is null or topic.is_critical then
    return new;
  end if;
  select p.is_enabled into allowed from iam.notification_preference p where p.account_id = who and p.topic_id = topic.id and p.channel = new.channel;
  if not coalesce(allowed, topic.is_on_by_default)
     or exists (select from iam.notification_channel c where c.account_id = who and c.channel = new.channel and not c.is_enabled) then
    raise exception 'Foydalanuvchi bu xabarni % orqali olmaydi', new.channel using errcode = 'check_violation';
  end if;
  if new.state = 'queued' then
    new.hold_until := iam.quiet_until(who, new.queued_at);
    if new.hold_until is not null then
      new.state := 'held';
    end if;
  end if;
  return new;
end $$;
create trigger plan before insert on iam.notification_delivery for each row execute function iam.plan_delivery();

-- Two-step login: a challenge uses the person's own active method and refreshes the session
create function iam.finish_challenge() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.completed_at is not null then
    raise exception 'Tasdiq allaqachon ishlatilgan' using errcode = 'integrity_constraint_violation';
  end if;
  if new.session_id is not null and not exists (select from iam.session s where s.id = new.session_id and s.account_id = new.account_id) then
    raise exception 'Seans boshqa foydalanuvchiniki' using errcode = 'check_violation';
  end if;
  if new.method_id is not null and not exists (
      select from iam.mfa_method m where m.id = new.method_id and m.account_id = new.account_id and m.state = 'active') then
    raise exception 'Himoya usuli faol emas yoki boshqa foydalanuvchiniki' using errcode = 'check_violation';
  end if;
  if new.completed_at is not null then
    if new.method_id is null then
      raise exception 'Qaysi usul bilan tasdiqlangani ko''rsatilmagan' using errcode = 'check_violation';
    end if;
    update iam.session set mfa_at = new.completed_at where id = new.session_id;
    update iam.mfa_method set last_used_at = new.completed_at where id = new.method_id;
  end if;
  return new;
end $$;
create trigger finish before insert or update on iam.mfa_challenge for each row execute function iam.finish_challenge();
create function iam.guard_backup_code() returns trigger language plpgsql as $$
begin
  if old.used_at is not null or new.code_hash <> old.code_hash or new.account_id <> old.account_id then
    raise exception 'Zaxira kod bir marta ishlaydi' using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end $$;
create trigger once before update on iam.mfa_backup_code for each row execute function iam.guard_backup_code();
create function iam.mfa_ok(session uuid, permission_code text) returns boolean language sql stable as $$
  select coalesce((select p.mfa_within is null or coalesce(s.mfa_at > now() - p.mfa_within, false)
                   from iam.session s, iam.permission p
                   where s.id = session and s.revoked_at is null and s.expires_at > now() and p.code = permission_code), false)
$$;
comment on function iam.mfa_ok(uuid, text) is 'Seansda bu amal uchun ikkinchi bosqich yetarlicha yangi tasdiqlanganmi';

-- Events: written in the same transaction as the change, taken by workers without collisions, then moved to the log
create function ops.emit_event(event_code text, subject_kind text, subject_id uuid, payload jsonb, headers jsonb default '{}', trace_id text default null)
returns uuid language plpgsql as $$
declare
  kind uuid;
  event uuid;
begin
  select t.id into kind from ops.event_type t where t.code = event_code and not t.is_retired;
  if kind is null then
    raise exception 'Voqea turi ro''yxatda yo''q: %', event_code using errcode = 'check_violation';
  end if;
  insert into ops.event_outbox (event_type_id, subject_kind, subject_id, payload, headers, trace_id)
    values (kind, emit_event.subject_kind, emit_event.subject_id, emit_event.payload, emit_event.headers, emit_event.trace_id) returning id into event;
  return event;
end $$;
create function ops.claim_events(max_rows int, lease interval default '1 minute') returns setof ops.event_outbox language sql as $$
  update ops.event_outbox o set locked_until = clock_timestamp() + lease, attempts = o.attempts + 1
  where o.id in (select e.id from ops.event_outbox e
                 where e.run_after <= clock_timestamp() and (e.locked_until is null or e.locked_until < clock_timestamp()) and e.attempts < 10
                 order by e.run_after, e.created_at limit max_rows for update skip locked)
  returning o.*
$$;
create function ops.finish_event(event uuid) returns boolean language sql as $$
  with done as (delete from ops.event_outbox where id = event returning *),
       kept as (insert into ops.event_log (id, event_type_id, subject_kind, subject_id, payload, headers, trace_id)
                select id, event_type_id, subject_kind, subject_id, payload, headers, trace_id from done returning 1)
  select exists (select from kept)
$$;
create function ops.fail_event(event uuid, error text) returns void language sql as $$
  update ops.event_outbox set last_error = error, locked_until = null, run_after = clock_timestamp() + interval '10 seconds' * power(2, least(attempts, 10))
  where id = event
$$;
comment on function ops.emit_event(text, text, uuid, jsonb, jsonb, text) is 'Voqeani asosiy o''zgarish bilan bitta amalda navbatga yozadi';
comment on function ops.claim_events(int, interval) is 'Ishchi dastur uchun navbatdagi voqealar, ikki ishchi bir voqeani olmaydi';
comment on function ops.finish_event(uuid) is 'Yuborilgan voqeani navbatdan tarixga o''tkazadi';
comment on function ops.fail_event(uuid, text) is 'Xatoni yozadi va keyinroq qayta urinadi, 10 urinishdan keyin to''xtaydi';
create trigger append_only before update or delete on ops.event_log for each row execute function core.forbid_change();

-- AR: the reward is given only on the spot and in time; a group has a member limit
create function tour.check_ar_run() returns trigger language plpgsql as $$
declare c record;
begin
  select position, trigger_radius_m, time_limit_s, is_active into c from tour.ar_challenge where id = new.challenge_id;
  if not c.is_active then
    raise exception 'Topshiriq yopilgan' using errcode = 'check_violation';
  end if;
  if not st_dwithin(st_force2d(c.position)::geography, new.location::geography, c.trigger_radius_m) then
    raise exception 'O''yinchi topshiriq joyida emas' using errcode = 'check_violation';
  end if;
  if new.duration_s > c.time_limit_s then
    raise exception 'Vaqt tugagan' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger on_the_spot before insert on tour.ar_challenge_run for each row execute function tour.check_ar_run();
create function tour.check_ar_member() returns trigger language plpgsql as $$
declare s record; present int;
begin
  select max_members, ended_at into s from tour.ar_session where id = new.session_id for update;
  if s.ended_at is not null then
    raise exception 'AR sayohat tugagan' using errcode = 'check_violation';
  end if;
  select count(*) into present from tour.ar_session_member where session_id = new.session_id and account_id <> new.account_id and left_at is null;
  if new.left_at is null and present >= s.max_members then
    raise exception 'AR sayohatda joy qolmagan' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger has_place before insert on tour.ar_session_member for each row execute function tour.check_ar_member();

-- Roles of the two servers (the same as migrations/0015_db_roles.sql)
-- The two servers reach the database as these and not as the superuser: each may do what its code does and no more;
-- a table added later is closed to both until a migration opens it. Neither logs in until the deployment gives it a
-- password. The superuser stays for migrations and backups. Where a column decides money, ownership or what happened
-- when, only the columns the code writes are named.
do $$ begin
  if not exists (select from pg_roles where rolname = 'uz3d_api') then create role uz3d_api nologin; end if;
  if not exists (select from pg_roles where rolname = 'uz3d_game') then create role uz3d_game nologin; end if;
  execute format('revoke temporary on database %I from public', current_database());
end $$;

-- the account server
grant usage on schema core, biz, iam, game, social, pay, ops to uz3d_api;
grant select on biz.mxik_code, game.item, game.loot_box_version, game.loot_drop,
  game.loot_opening, game.wallet, game.wallet_entry, game.xp_entry, game.xp_rule, iam.account_role,
  iam.consent_document, iam.permission, iam.role_permission, pay.price, pay.sku, pay.spending_limit,
  social.voice_clip to uz3d_api;
grant select, insert, update, delete on iam.account, iam.consent, iam.data_request, iam.identity, iam.profile,
  iam.session, social.appeal, social.invite, social.report, social.sanction to uz3d_api;
grant select, insert, update on social.moderation_case to uz3d_api;
grant select, insert, delete on iam.age_verification, iam.block to uz3d_api;
grant select, insert on core.currency, pay.ledger_account, pay.order_item, pay.provider to uz3d_api;
grant select, delete on game.deed, game.inventory, game.inventory_log, game.player_place, iam.device, iam.setting,
  social.friendship to uz3d_api;
-- a player is made and, on a closed account, emptied or removed; whose it is and what it earned are the game's
grant select, delete, insert (account_id), update (last_position, last_heading_deg, title_code)
  on game.player to uz3d_api;
-- money: an order and a payment are written once, then only move on
grant select, insert (account_id, number, currency_id, subtotal, total), update (state) on pay.purchase to uz3d_api;
grant select, insert (purchase_id, provider_id, amount, idempotency_key, is_test, expires_at),
  update (state, external_id, prepare_no, provider_time, expires_at, paid_at, cancelled_at, failure_code)
  on pay.payment to uz3d_api;
grant select, insert (account_id, feature_code, origin, order_item_id, active), update (revoked_at)
  on pay.entitlement to uz3d_api;
grant select, insert (account_id, scope, period, period_start, spent), update (spent)
  on pay.spending_counter to uz3d_api;
grant select, insert (payment_id, kind, total, vat_total, state) on pay.fiscal_receipt to uz3d_api;
-- pay.check_operation adds up what was just written, as whoever wrote it; `on conflict` and `returning` read too
grant select, insert (operation_id, account_id, delta_amount, payment_id, refund_id) on pay.ledger_entry to uz3d_api;
grant select, insert (payment_id, amount, reason, state, external_id, approved_by) on pay.refund to uz3d_api;
grant select, insert (payment_id, provider_id, external_event_id, method, payload, signature_ok, response)
  on pay.payment_event to uz3d_api;
-- history: written, never read back, and the moment is the database's
grant insert (actor_id, action, subject_kind, subject_id, after, ip) on iam.audit to uz3d_api;
-- faults and testers' reports (apps/api/src/faults.ts)
grant select, insert, update, delete on ops.client_error to uz3d_api;
grant select, insert, delete on ops.client_error_sample, ops.perf_sample, ops.support_ticket, ops.support_message
  to uz3d_api;

-- the game server
-- A ledger entry moves the balance with the owner's rights: the role itself cannot write a balance at all.
alter function game.apply_wallet_entry() security definer set search_path = pg_catalog, pg_temp;
grant usage on schema core, iam, game, social to uz3d_game;
grant select, insert on game.coin, game.inventory, game.item, game.loot_box, game.wallet_entry, game.xp_entry,
  game.xp_rule to uz3d_game;
grant select, insert (player_id, coin_id) on game.wallet to uz3d_game;
grant select, insert, update on game.job_order, game.player_place to uz3d_game;
grant select, insert, update (published_at) on game.loot_box_version to uz3d_game;
grant select, insert, update (weight) on game.loot_drop to uz3d_game;
grant select, insert, update (wallet_entry_id) on game.loot_opening to uz3d_game;
grant select, insert, update, delete on game.deed to uz3d_game;
grant select, insert, delete on social.friendship to uz3d_game;
grant select, insert, update (time_ms, ghost, updated_at) on game.best_time to uz3d_game;
grant select, insert, update (kind, path, length_m) on game.race_track to uz3d_game;
grant select, delete on game.best_time to uz3d_api;
grant select on game.race_track to uz3d_api;
grant insert on game.inventory_log to uz3d_game;
grant select, update (xp, level, last_position, last_heading_deg) on game.player to uz3d_game;
-- of the account server's tables only what a rule in the game asks. updated_at: a row lock needs one column to write
grant select (id, state), update (updated_at) on iam.account to uz3d_game;
grant select (account_id, blocked_id, guest_code) on iam.block to uz3d_game;
-- game.check_opening asks, for a paid box, whether its opener is a confirmed adult
grant select (account_id, is_adult, method, expires_at) on iam.age_verification to uz3d_game;
grant select (account_id, kind, revoked_at, active) on social.sanction to uz3d_game;
grant select (id, reporter_id, target_account_id, created_at, counted_at, heard), update (heard)
  on social.report to uz3d_game;

-- The race of the week (the same as migrations/0019_week_race.sql). The amounts and who is paid are settled here:
-- whoever calls chooses neither.
create function game.week_race_prizes() returns integer[] language sql immutable as
  $$ select array[150000, 100000, 70000, 30000, 30000, 30000, 30000, 30000, 30000, 30000] $$;
-- The level a prize asks for, the same as a gift does: a throwaway account has none of it.
create function game.week_race_level() returns integer language sql immutable as $$ select 3 $$;
-- Pays the fastest of a finished week, once: the week's row is taken first, in the same transaction as the money.
-- Of the people the ranking shows (apps/api/src/race.ts), those of that level with no suspension at any time since
-- the week began. A day after its end, so that a cheated time of its last hour can still be acted on.
create function game.pay_week_race(the_week date) returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  prizes constant integer[] := game.week_race_prizes();
  today constant date := (now() at time zone 'Asia/Tashkent')::date;
  track uuid;
  purse uuid;
  winner record;
  n integer := 0;
begin
  update game.week_race set paid_at = now()
    where week = the_week and paid_at is null and week + 8 <= today
    returning track_id into track;
  if track is null then return 0; end if;
  for winner in
    select g.id as player, a.id as account
    from game.best_time b
    join game.player g on g.id = b.player_id
    join iam.account a on a.id = g.account_id
    where b.track_id = track and b.period = 'w:' || to_char(the_week, 'YYYY-MM-DD')
      and a.state in ('guest', 'active') and g.level >= game.week_race_level()
      and not exists (select from social.sanction s where s.account_id = a.id and s.revoked_at is null
        and s.kind in ('suspension', 'permanent_ban')
        and s.active && tstzrange(the_week::timestamp at time zone 'Asia/Tashkent', null))
      and exists (select from iam.identity i where i.account_id = a.id)
      and (a.age_mode = 'adult' or extract(year from age(today, a.birth_date)) >= 18)
    order by b.time_ms, b.updated_at
    limit cardinality(prizes)
  loop
    n := n + 1;
    insert into game.coin (code, name) values ('som', '{"uz":"so‘m","ru":"сум","en":"soum"}')
      on conflict (code) do nothing;
    insert into game.wallet (player_id, coin_id) select winner.player, id from game.coin where code = 'som'
      on conflict do nothing;
    select w.id into purse from game.wallet w join game.coin k on k.id = w.coin_id and k.code = 'som'
      where w.player_id = winner.player;
    insert into game.wallet_entry (wallet_id, delta, balance_after, reason, idempotency_key)
      values (purse, prizes[n], 0, 'race', 'week-race:' || to_char(the_week, 'YYYY-MM-DD') || '@' || winner.account);
    insert into game.achievement (code, title, description, rarity, condition) values ('week-race',
      '{"uz":"Hafta poygasi ğolibi","ru":"Призёр гонки недели","en":"Race of the week winner"}',
      '{"uz":"Hafta trassasida eng tez 10 kishidan biri","ru":"В десятке быстрейших на трассе недели","en":"One of the ten fastest on the week''s track"}',
      'rare', '{"week_race_top":10}') on conflict (code) do nothing;
    insert into game.player_achievement (player_id, achievement_id)
      select winner.player, id from game.achievement where code = 'week-race'
      on conflict do nothing;
  end loop;
  return n;
end $$;
revoke execute on function game.pay_week_race(date) from public;
grant execute on function game.pay_week_race(date) to uz3d_game;
grant select, insert (week, track_id) on game.week_race to uz3d_game;
grant select on game.week_race to uz3d_api;
grant select on game.achievement to uz3d_api;
grant select, delete on game.player_achievement to uz3d_api;

-- the day's tasks (migrations/0020_daily_tasks.sql)
grant select, insert, update (done, paid) on game.daily_task to uz3d_game;
grant select, insert on game.daily_closed to uz3d_game;
grant select, delete on game.daily_task, game.daily_closed to uz3d_api;
