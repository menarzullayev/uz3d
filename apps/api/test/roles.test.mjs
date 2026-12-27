// What the two servers' database roles may not do, tried on their own connections (migration 0015). That they may do
// all their work is proven by every other test here and in apps/game/test/db, which run the servers as these roles.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import pg from 'pg';

const urls = { api: process.env.TEST_API_DATABASE_URL, game: process.env.TEST_GAME_DATABASE_URL };
assert.ok(urls.api && urls.game, 'run through `pnpm test`, which starts the database');
const clients = {};
for (const [who, connectionString] of Object.entries(urls)) {
  clients[who] = new pg.Client({ connectionString });
  await clients[who].connect();
}
after(() => Promise.all(Object.values(clients).map((c) => c.end())));

const NEITHER = [
  'create table public.x (a int)',
  'create table game.x (a int)',
  'create temp table x (a int)',
  'create schema x',
  'create role x',
  'drop table social.friendship',
  'alter table iam.account add x int',
  'truncate social.friendship',
  'alter table iam.audit disable trigger all',
  'set role postgres',
  "select pg_read_file('postgresql.conf')",
  "copy (select 1) to program 'true'",
  // nobody's work yet: the city's tables, and what partners may do
  'select from geo.tile',
  'select from biz.oauth_grant',
  // the history of what staff did
  'select from iam.audit',
  'delete from iam.audit',
];
const NOT = {
  api: [
    // money in the game is the game server's to write, and who is a moderator is the owner's
    'insert into game.wallet_entry default values',
    'update game.wallet set balance = 1000000',
    'insert into iam.account_role default values',
    'delete from pay.ledger_entry',
    // whose a player is and what they earned, what a payment was for, and when a thing happened
    'update game.player set account_id = id',
    'update game.player set xp = 1000000',
    'update pay.payment set amount = 1',
    'update pay.purchase set total = 1',
    'update pay.purchase set account_id = id',
    'update pay.entitlement set active = active',
    'insert into iam.audit (action, at) values (null, now())',
    'insert into pay.ledger_entry (booked_at) values (now())',
  ],
  game: [
    // of the account server's tables only what a rule asks
    'select birth_date from iam.account',
    'select public_code from iam.account',
    'select from iam.identity',
    'select from iam.session',
    'select from iam.profile',
    'select from pay.payment',
    "update iam.account set state = 'active'",
    'delete from iam.account',
    'delete from iam.block',
    'insert into social.sanction default values',
    'update social.sanction set revoked_at = now()',
    'delete from social.report',
    'update social.report set target_account_id = reporter_id',
    'update game.player set account_id = id',
    // a balance moves only by a ledger entry, also for one who sets the flag the guard looks at
    "select set_config('game.wallet_entry', 'on', false); update game.wallet set balance = 1000000",
    'insert into game.wallet (player_id, coin_id, balance) values (null, null, 1000000)',
    'update game.loot_box_version set version = 9',
    'update game.loot_drop set probability = 1',
  ],
};

for (const who of ['api', 'game']) {
  test(`the ${who} role is refused what is not its work`, async () => {
    const { rows } = await clients[who].query(
      `select current_user as name, rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication as much,
         (select count(*)::int from pg_auth_members where member = r.oid) as member_of
       from pg_roles r where rolname = current_user`,
    );
    assert.deepEqual(rows[0], { name: `uz3d_${who}`, much: false, member_of: 0 });
    for (const forbidden of [...NEITHER, ...NOT[who]])
      await assert.rejects(clients[who].query(forbidden), { code: '42501' }, forbidden);
  });
}
