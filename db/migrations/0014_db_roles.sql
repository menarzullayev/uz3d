-- The two servers reach the database as these and not as the superuser: each may do what its code does today and no
-- more; a table added later is closed to both until a migration opens it. Neither logs in until the deployment gives
-- it a password. The superuser stays for migrations and backups.
do $$ begin
  if not exists (select from pg_roles where rolname = 'uz3d_api') then create role uz3d_api nologin; end if;
  if not exists (select from pg_roles where rolname = 'uz3d_game') then create role uz3d_game nologin; end if;
  execute format('revoke temporary on database %I from public', current_database());
end $$;

-- the account server
grant usage on schema core, biz, iam, game, social, pay, ops to uz3d_api;
grant select on public.schema_migration, biz.mxik_code, game.item, game.loot_box_version, game.loot_drop,
  game.loot_opening, game.wallet, game.wallet_entry, game.xp_entry, game.xp_rule, iam.account_role,
  iam.consent_document, iam.permission, iam.role_permission, pay.price, pay.sku, pay.spending_limit, social.voice_clip to uz3d_api;
grant select, insert, update, delete on game.player, iam.account, iam.consent, iam.data_request, iam.identity,
  iam.profile, iam.session, social.appeal, social.report, social.sanction, ops.client_error to uz3d_api;
grant select, insert, update on pay.entitlement, pay.payment, pay.purchase, pay.spending_counter,
  social.moderation_case to uz3d_api;
grant select, insert, delete on iam.age_verification, iam.block, ops.client_error_sample, ops.perf_sample to uz3d_api;
grant select, insert on core.currency, pay.fiscal_receipt, pay.ledger_account, pay.order_item, pay.provider
  to uz3d_api;
grant select, delete on game.deed, game.inventory, game.inventory_log, game.player_place, iam.device, iam.setting,
  social.friendship to uz3d_api;
-- history: written, never read back
grant insert on iam.audit to uz3d_api;
grant select, insert on pay.refund to uz3d_api;
-- pay.check_operation adds up what was just written, as whoever wrote it
grant select, insert on pay.ledger_entry to uz3d_api;
-- `on conflict` reads the columns it decides by
grant select, insert on pay.payment_event to uz3d_api;

-- the game server
grant usage on schema core, iam, game, social to uz3d_game;
grant select, insert on game.coin, game.inventory, game.item, game.loot_box, game.wallet, game.wallet_entry,
  game.xp_entry, game.xp_rule to uz3d_game;
grant select, insert, update on game.job_order, game.loot_box_version, game.loot_drop, game.loot_opening,
  game.player_place to uz3d_game;
grant select, insert, update, delete on game.deed to uz3d_game;
grant select, insert, delete on social.friendship to uz3d_game;
grant insert on game.inventory_log to uz3d_game;
grant select, update (xp, level, last_position, last_heading_deg) on game.player to uz3d_game;
-- a ledger entry moves the balance (game.apply_wallet_entry runs as whoever adds it)
grant update (balance) on game.wallet to uz3d_game;
-- of the account server's tables only what a rule in the game asks. updated_at: a row lock needs one column to write
grant select (id, state), update (updated_at) on iam.account to uz3d_game;
grant select (account_id, blocked_id, guest_code) on iam.block to uz3d_game;
-- game.check_opening asks, for a paid box, whether its opener is a confirmed adult
grant select (account_id, is_adult, method, expires_at) on iam.age_verification to uz3d_game;
grant select (account_id, kind, revoked_at, active) on social.sanction to uz3d_game;
grant select (id, reporter_id, target_account_id, created_at, counted_at, heard), update (heard)
  on social.report to uz3d_game;
