// Bans, mutes and blocks from a real database, felt over real sockets.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import type { GameServices } from '../../src/feature.ts';
import { moderationFeature } from '../../src/moderation/index.ts';
import { startServer } from '../../src/server.ts';
import { connect, until } from '../client.ts';

const url = process.env.TEST_DATABASE_URL!;
assert.ok(url, 'run through `pnpm test`, which starts the database');
const db = new pg.Client({ connectionString: url });
let server: Awaited<ReturnType<typeof startServer>>;
let service: GameServices['moderation'];
before(async () => {
  await db.connect();
  server = await startServer({
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 5,
    city: 't',
    spawn: [0, 0, 0, 0],
    // the token is the account, as a checked ticket would say
    identify: async (account) => ({ account: account!, guest: false, name: 'x', adult: true }),
    features: [
      moderationFeature({ url, everySeconds: 0.1 }),
      { name: 'probe', after: ['moderation'], start: (ctx) => void (service = ctx.find('moderation')!) },
    ],
  });
});
after(async () => {
  await server.stop();
  await db.end();
});

async function account(): Promise<string> {
  const r = await db.query('insert into iam.account (public_code) values ($1) returning id', [
    randomUUID().slice(0, 12),
  ]);
  return r.rows[0].id;
}
const sanction = (who: string, kind: string) =>
  db.query(
    `insert into social.sanction (account_id, kind, reason, active) values ($1, $2, '{"uz":"x"}', tstzrange(now(), null))`,
    [who, kind],
  );
async function player(who: string) {
  const c = await connect(server.port);
  c.hello(who);
  await c.welcome();
  const heard = () => c.slow.flatMap((m) => (m.type === 'chat' ? [m.text] : []));
  const chat = (text: string) => c.say({ type: 'chat', text });
  /** Its own echo says the server has handled it. */
  const tell = async (text: string) => {
    chat(text);
    await until(() => heard().includes(text), `own ${text}`);
  };
  return { ...c, heard, chat, tell };
}
const pause = () => new Promise((r) => setTimeout(r, 400));

test('a block silences both ways, a mute the speaker, a ban ends the line', async () => {
  const [a, b] = [await account(), await account()];
  const one = await player(a);
  const two = await player(b);
  await pause(); // neighbours are found on a tick
  await one.tell('hello');
  await until(() => two.heard().includes('hello'), 'the neighbour hears');

  assert.equal(service.blocked(a, b), false);
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [a, b]);
  await pause();
  // what another feature asks, whichever way round; nobody is taken as unblocked before their rules are read
  assert.deepEqual(
    [service.blocked(a, b), service.blocked(b, a), service.blocked(a, await account())],
    [true, true, true],
  );
  await two.tell('from the blocked');
  await one.tell('from the blocker');
  await pause();
  assert.ok(!one.heard().includes('from the blocked'));
  assert.ok(!two.heard().includes('from the blocker'));

  await db.query('delete from iam.block where account_id = $1', [a]);
  await sanction(b, 'text_mute');
  await pause();
  two.chat('while muted');
  await two.error('muted');
  await pause();
  assert.ok(!one.heard().includes('while muted') && !two.heard().includes('while muted'));
  await one.tell('still talking');
  await until(() => two.heard().includes('still talking'), 'the muted one still hears');

  await sanction(b, 'suspension');
  await two.error('banned');
  await until(() => two.ws.readyState === WebSocket.CLOSED, 'the line closes');
  assert.equal(one.ws.readyState, WebSocket.OPEN);
});

test('a muted or banned account has no moment to speak in when it comes back', async () => {
  const [a, b] = [await account(), await account()];
  await sanction(a, 'text_mute');
  const muted = await player(a);
  muted.chat('at once');
  await muted.error('muted');
  await sanction(b, 'permanent_ban');
  const banned = await player(b);
  await banned.error('banned');
  await until(() => banned.ws.readyState === WebSocket.CLOSED, 'the line closes');
});

test('while the rules cannot be read the chat stays closed, and opens when they can', async () => {
  const a = await account();
  await db.query('begin');
  await db.query('lock table social.sanction in access exclusive mode');
  const c = await connect(server.port);
  c.hello(a);
  // the join waits for the query to be given up
  await until(() => c.slow.find((m) => m.type === 'welcome'), 'welcome', 8000);
  c.say({ type: 'chat', text: 'too early' });
  await c.error('muted');
  await db.query('commit');
  await until(
    () => {
      c.say({ type: 'chat', text: 'now' });
      return c.slow.some((m) => m.type === 'chat' && m.text === 'now');
    },
    'the chat opens',
    8000,
  );
});

test('an account whose removal was asked for is sent away', async () => {
  const a = await account();
  const c = await player(a);
  await db.query(`update iam.account set state = 'deletion_requested' where id = $1`, [a]);
  await c.error('banned');
  await until(() => c.ws.readyState === WebSocket.CLOSED, 'the line closes');
});
