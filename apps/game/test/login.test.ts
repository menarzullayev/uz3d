import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startServer } from '../src/server.ts';
import { checkingKey, readTicket, signingKey, signTicket, type Ticket } from '../src/ticket.ts';
import { connect, until } from './client.ts';

const pair = () => generateKeyPairSync('ed25519');
const { privateKey, publicKey } = pair();
const soon = () => Math.floor(Date.now() / 1000) + 60;
const ticket = (over: Partial<Ticket> = {}): Ticket => ({
  account: randomUUID(),
  player: randomUUID(),
  name: 'Aziz',
  age: 'teen',
  id: randomUUID(),
  expires: soon(),
  ...over,
});
const sign = (over?: Partial<Ticket>) => signTicket(ticket(over), privateKey);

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

test('the server does not start when nobody could log in', () => {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '../src/main.ts')], {
    env: { ...process.env, TICKET_PUBLIC_KEY: '', GAME_PORT: '0' },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /TICKET_PUBLIC_KEY/);
});

let server: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  server = await startServer({
    ...{ host: '127.0.0.1', port: 0, maxPlayers: 2, city: 'test', spawn: [0, 0.6, 0] },
    ticketKey: publicKey,
    anonymous: false,
    helloMs: 300,
  });
});
after(() => server.stop());
const join = async (token: string) => {
  const c = await connect(server.port);
  c.hello(token);
  await c.welcome();
  return c;
};
const empty = () => until(() => server.world.bodies.size === 0, 'empty world');

test('only a ticket gets in, and only once', async () => {
  const c = await connect(server.port);
  c.hello();
  await c.error('login-needed');
  c.hello('not a ticket');
  await c.error('bad-ticket');
  c.hello(signTicket(ticket(), pair().privateKey));
  c.hello(sign({ expires: soon() - 120 }));
  await until(() => c.slow.filter((m) => m.type === 'error' && m.code === 'bad-ticket').length === 3, 'three refusals');
  assert.equal(server.world.bodies.size, 0);

  const token = sign();
  const a = await join(token);
  c.hello(token);
  await until(() => c.slow.filter((m) => m.type === 'error' && m.code === 'bad-ticket').length === 4, 'used twice');
  a.ws.close();
  c.ws.close();
  await empty();
});

test('others see the name from the ticket; the same account joining again replaces the first', async () => {
  const account = randomUUID();
  const first = await join(sign({ account, name: 'Dilnoza' }));
  const other = await join(sign({ name: 'Bobur' }));
  await until(() => other.slow.some((m) => m.type === 'seen' && m.list.some((l) => l.name === 'Dilnoza')), 'name');

  // the server is full (2), yet the same person can always come back
  const second = await join(sign({ account, name: 'Dilnoza' }));
  await first.error('elsewhere');
  await until(() => first.closed() === 4000, 'the first is closed');
  assert.equal(server.world.bodies.size, 2);

  const third = await connect(server.port);
  third.hello(sign());
  await third.error('full');
  for (const c of [second, other, third]) c.ws.close();
  await empty();
});

test('silent sockets are closed and there are not too many of them', async () => {
  const idle = await Promise.all([1, 2, 3, 4].map(() => connect(server.port)));
  await assert.rejects(connect(server.port), 'the fifth socket of a two player server');
  await until(() => idle.every((c) => c.closed() === 4001), 'closed for saying nothing', 4000);
  (await connect(server.port)).ws.close();
});
