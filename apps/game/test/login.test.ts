import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { PROTOCOL } from '@uz3d/core';
import { ticketIdentify } from '../src/identify.ts';
import { network } from '../src/network.ts';
import { startServer } from '../src/server.ts';
import { checkingKey, readTicket, signingKey, signTicket, TICKET_SECONDS, type Ticket } from '../src/ticket.ts';
import { connect, until } from './client.ts';

const pair = () => generateKeyPairSync('ed25519');
const { privateKey, publicKey } = pair();
const soon = () => Math.floor(Date.now() / 1000) + 60;
const ticket = (over: Partial<Ticket> = {}): Ticket => ({
  account: randomUUID(),
  player: randomUUID(),
  name: 'Aziz',
  guest: false,
  age: 'teen',
  id: randomUUID(),
  expires: soon(),
  ...over,
});
const sign = (over?: Partial<Ticket>) => signTicket(ticket(over), privateKey);
const plain = {
  host: '127.0.0.1',
  port: 0,
  maxPlayers: 5,
  city: 't',
  spawn: [0, 0, 0, 0] as [number, number, number, number],
};

test('a ticket is read only when genuine and current', () => {
  const t = ticket();
  const good = signTicket(t, privateKey);
  assert.deepEqual(readTicket(good, publicKey), t);
  assert.equal(readTicket(good, publicKey, t.expires), undefined, 'expired');
  assert.equal(readTicket(good, pair().publicKey), undefined, 'another key');
  const [body, signature] = good.split('.');
  const forged = Buffer.from(JSON.stringify({ ...t, age: 'adult' })).toString('base64url');
  for (const bad of ['', '.', 'x', body, `${forged}.${signature}`, `${body}.${signature.slice(2)}`, `${good}.more`])
    assert.equal(readTicket(bad, publicKey), undefined, bad);
  assert.equal(readTicket(sign({ name: 'a'.repeat(900) }), publicKey), undefined, 'too long to be checked');
});

test('keys come from base64 DER and only Ed25519 is taken', () => {
  const b64 = (k: ReturnType<typeof pair>['privateKey'], type: 'pkcs8' | 'spki') =>
    k.export({ format: 'der', type }).toString('base64');
  const good = signTicket(ticket(), signingKey(b64(privateKey, 'pkcs8')));
  assert.ok(readTicket(good, checkingKey(b64(publicKey, 'spki'))));
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => signingKey(b64(rsa.privateKey, 'pkcs8')), /Ed25519/);
  assert.throws(() => checkingKey(b64(rsa.publicKey, 'spki')), /Ed25519/);
});

test('a ticket gets in once, never one signed before the server started', async () => {
  let now = Date.now() / 1000;
  const identify = ticketIdentify(publicKey, () => now);
  const t = ticket({ age: 'adult' });
  const token = signTicket(t, privateKey);
  assert.deepEqual(await identify(token), {
    account: t.account,
    guest: false,
    name: 'Aziz',
    adult: true,
    issued: t.expires - TICKET_SECONDS,
    undeclared: true,
  });
  const said = ticket({ age: 'teen', declared: true });
  assert.equal((await identify(signTicket(said, privateKey)))?.undeclared, undefined);
  assert.equal(await identify(token), undefined, 'used');
  assert.equal(await identify(undefined), undefined);
  assert.equal((await identify(sign({ guest: true })))?.name, '', 'the client names a guest itself');
  assert.equal(await identify(sign({ expires: soon() - 5 })), undefined, 'signed before the start');
  now += 30;
  assert.equal(await identify(token), undefined, 'still used after a sweep');
});

test('the game server takes a ticket, not a bare or a used one', async () => {
  const s = await startServer({ ...plain, identify: ticketIdentify(publicKey) });
  const token = sign({ name: 'Dilnoza' });
  const a = await connect(s.port);
  a.hello(token);
  await a.welcome();
  for (const bad of [undefined, token, signTicket(ticket(), pair().privateKey)]) {
    const c = await connect(s.port);
    c.hello(bad);
    await c.error('bad-token');
  }
  assert.equal(s.world.bodies.size, 1);
  await s.stop();
});

test('others get the public code of everybody who came with a ticket, a guest too', async () => {
  const s = await startServer({ ...plain, identify: ticketIdentify(publicKey) });
  const [member, guest] = [await connect(s.port), await connect(s.port)];
  member.hello(sign({ code: 'MEMBERCODE' }));
  await member.welcome();
  // as long as the sealed code of a visit: a client drops the whole message if the contract allows less
  const sealed = 'g'.repeat(62);
  guest.hello(sign({ guest: true, code: sealed }));
  await guest.welcome();
  const seen = (c: typeof member) => () => c.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).at(0);
  assert.equal((await until(seen(guest), 'the guest sees the member')).code, 'MEMBERCODE');
  assert.equal((await until(seen(member), 'the member sees the guest')).code, sealed, 'to report or block by');
  await s.stop();
});

test('an 18+ server lets in adults only', async () => {
  const s = await startServer({ ...plain, adultsOnly: true, identify: ticketIdentify(publicKey) });
  const teen = await connect(s.port);
  teen.hello(sign({ age: 'teen' }));
  await teen.error('adults-only');
  const adult = await connect(s.port);
  adult.hello(sign({ age: 'adult' }));
  await adult.welcome();
  assert.equal(s.world.bodies.size, 1);
  await s.stop();
});

test('players with tickets are not held to the address limit of those without, only to half the city', async () => {
  const s = await startServer({ ...plain, maxPlayers: 8, maxPerAddress: 2, identify: ticketIdentify(publicKey) });
  for (let i = 0; i < 4; i++) {
    const c = await connect(s.port);
    c.hello(sign());
    await c.welcome();
  }
  await assert.rejects(connect(s.port), 'one address does not get the whole city');
  await s.stop();
});

test('address limits count an IPv6 network, not one of its addresses', async () => {
  assert.equal(network('2001:DB8::1'), '2001:db8:0:0::/64');
  assert.equal(network('2001:db8:1:2::1', 48), '2001:db8:1::/48');
  assert.equal(network('0000:0000:0000:0000:0000:0000:0000:0001'), '0:0:0:0::/64');
  assert.equal(network('0000:0000:0000:0000:0000:ffff:c000:0201'), '192.0.2.1');
  assert.equal(network('::ffff:192.0.2.1'), '::ffff:192.0.2.1');
  assert.equal(network('192.0.2.1'), '192.0.2.1');
  // the large network: an IPv6 /32, an IPv4 /16
  assert.equal(network('2001:db8:1:2::1', 32), '2001:db8::/32');
  for (const ip of ['192.0.2.1', '::ffff:192.0.2.1', '0000:0000:0000:0000:0000:ffff:c000:0201'])
    assert.equal(network(ip, 32), '192.0/16');

  const s = await startServer({ ...plain, maxPerAddress: 2, addressHeader: 'x-real-ip' });
  const from = (ip: string) => connect(s.port, { 'x-real-ip': ip });
  // only lines that have said hello count
  for (const ip of ['2001:db8:1:2::1', '2001:db8:1:2::2']) {
    const line = await from(ip);
    line.say({ type: 'hello', protocol: PROTOCOL });
    await until(() => line.slow.find((m) => m.type === 'welcome'), 'welcome');
  }
  await assert.rejects(from('2001:db8:1:2::3'), 'the third line of one /64');
  await from('2001:db8:1:3::1');
  await s.stop();
});

test('a broken public key or a vague 18+ switch stops the start', () => {
  for (const env of [{ TICKET_PUBLIC_KEY: 'bm90IGEga2V5' }, { GAME_ADULTS_ONLY: 'true' }]) {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '../src/main.ts')], {
      env: { ...process.env, GAME_PORT: '0', ...env },
      encoding: 'utf8',
      // only so that a server that does start cannot hang the run: a loaded machine needs long to start one
      timeout: 60_000,
    });
    assert.equal(r.status, 1, JSON.stringify(env));
  }
});

test('where others can reach it the server does not start without the key and the database', async () => {
  // side by side: eleven starts one after another do not fit the test's time on a loaded machine
  const start = (env: NodeJS.ProcessEnv) =>
    new Promise<{ status: unknown; stderr: string; stdout: string }>((done) =>
      execFile(
        process.execPath,
        [path.join(import.meta.dirname, '../src/main.ts')],
        {
          // no built city, as in CI: the case that gets as far as the features must not spend the test's time loading it
          env: {
            ...process.env,
            GAME_PORT: '0',
            UZ3D_ASSETS: path.join(import.meta.dirname, 'no-assets'),
            TICKET_PUBLIC_KEY: '',
            DATABASE_URL: '',
            ...env,
          },
          encoding: 'utf8',
          timeout: 60_000,
        },
        (e, stdout, stderr) => done({ status: e ? e.code : 0, stdout, stderr }),
      ),
    );
  const both = {
    TICKET_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    DATABASE_URL: 'postgres://127.0.0.1:1/none',
  };
  // An address this machine does not have: a server that got past the check could not listen there either.
  const elsewhere = '192.0.2.1';
  const refused = (
    [
      [{}, 'set TICKET_PUBLIC_KEY and DATABASE_URL'],
      [{ TICKET_PUBLIC_KEY: both.TICKET_PUBLIC_KEY }, 'set DATABASE_URL'],
      [{ DATABASE_URL: both.DATABASE_URL }, 'set TICKET_PUBLIC_KEY'],
    ] as const
  ).flatMap(([env, named]) =>
    [elsewhere, '', '127.0.0.1.example.org'].map(async (GAME_HOST) => {
      const r = await start({ ...env, GAME_HOST });
      assert.equal(r.status, 1, `${GAME_HOST} ${named}`);
      assert.match(r.stderr, new RegExp(`can be reached by others: ${named}`));
    }),
  );
  // a database address that does not parse: no start without the bans, and the address stays out of the log
  const [r, broken] = await Promise.all([
    start({ ...both, GAME_HOST: elsewhere }),
    start({ DATABASE_URL: 'postgres://127.0.0.1:99999999/marker-of-the-address' }),
    ...refused,
  ]);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stderr, /can be reached by others/);
  assert.match(r.stderr, /port 0 is busy/, 'it got as far as listening');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /moderation did not start/);
  assert.doesNotMatch(broken.stderr + broken.stdout, /marker-of-the-address/);
});
