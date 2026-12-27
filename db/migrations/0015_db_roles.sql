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
grant select on public.schema_migration, biz.mxik_code, game.item, game.loot_box_version, game.loot_drop,
  game.loot_opening, game.wallet, game.wallet_entry, game.xp_entry, game.xp_rule, iam.account_role,
  iam.consent_document, iam.permission, iam.role_permission, pay.price, pay.sku, pay.spending_limit,
  social.voice_clip to uz3d_api;
grant select, insert, update, delete on iam.account, iam.consent, iam.data_request, iam.identity, iam.profile,
  iam.session, social.appeal, social.report, social.sanction to uz3d_api;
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
