// Bans, mutes and blocks from a real database, felt over real sockets.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { after, before, test } from 'node:test';
import { Flag, readSnapshot, writeInput } from '@uz3d/core';
import pg from 'pg';
import type { GameServices } from '../../src/feature.ts';
import { moderationFeature } from '../../src/moderation/index.ts';
import { startServer } from '../../src/server.ts';
import { connect, until } from '../client.ts';

// the features as the game server's own role, the test's own hands as the superuser
const admin = process.env.TEST_DATABASE_URL!;
const url = process.env.TEST_GAME_DATABASE_URL!;
assert.ok(admin && url, 'run through `pnpm test`, which starts the database');
const db = new pg.Client({ connectionString: admin });
let server: Awaited<ReturnType<typeof startServer>>;
let service: GameServices['moderation'];
before(async () => {
  await db.connect();
  server = await startServer({
    chatAfter: 0,
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 8,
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

/** An account says one line in two seconds at most. */
const breath = () => new Promise((r) => setTimeout(r, 2100));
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
async function player(who: string, port = server.port) {
  const c = await connect(port);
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
  await breath();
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
  await breath();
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

/** A server of its own with these rules, and the service other features ask. */
async function city(o: Parameters<typeof moderationFeature>[0]) {
  let asked!: GameServices['moderation'];
  const s = await startServer({
    host: '127.0.0.1',
    chatAfter: 0,
    port: 0,
    maxPlayers: 8,
    city: 't',
    spawn: [0, 0, 0, 0],
    // the token is the account; `guest:` before it says so
    identify: async (token) => {
      const guest = token!.startsWith('guest:');
      const account = token!.replace('guest:', '');
      const veil = guest ? {} : { veil: `veil-${account}` };
      return { account, guest, name: 'x', code: 'code', ...veil, adult: true };
    },
    features: [
      moderationFeature(o),
      { name: 'probe', after: ['moderation'], start: (ctx) => void (asked = ctx.find('moderation')!) },
    ],
  });
  return {
    s,
    blocked: (a: string, b: string) => asked.blocked(a, b),
    cut: (a: string, b: string) => asked.cut(a, b),
  };
}
const block = async (a: string, b: string, code = '') => {
  await db.query('insert into iam.block (account_id, blocked_id, guest_code) values ($1, $2, $3)', [a, b, code]);
  await db.query(`select pg_notify('moderation', $1)`, [a]);
};

test('a block the service has said holds at once, without waiting for the next look', async () => {
  const [a, b] = [await account(), await account()];
  const { s, blocked } = await city({ url, everySeconds: 1000 });
  await player(a, s.port);
  await player(b, s.port);
  await pause();
  assert.equal(blocked(a, b), false);
  await block(a, b);
  await until(() => blocked(a, b), 'told', 1500);
  await s.stop();
});

test('rules older than their time keep people apart, until they can be read again', async () => {
  const [a, b] = [await account(), await account()];
  const to = new URL(url);
  const lines = new Set<net.Socket>();
  let severed = false;
  // the way to the database, which can be cut
  const way = net.createServer((near) => {
    if (severed) return void near.destroy();
    const far = net.connect(Number(to.port), to.hostname);
    for (const s of [near, far]) {
      lines.add(s);
      s.on('error', () => {});
    }
    near.pipe(far).pipe(near);
  });
  await new Promise<void>((ok) => way.listen(0, '127.0.0.1', ok));
  const through = new URL(url);
  through.port = String((way.address() as net.AddressInfo).port);
  const { s, blocked, cut } = await city({ url: through.href, everySeconds: 0.1, staleSeconds: 1 });
  const one = await player(a, s.port);
  const { id } = await (await player(b, s.port)).welcome();
  const name = () => one.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).findLast((l) => l.id === id)?.name;
  await until(() => name() === 'x', 'named while the rules are fresh');
  assert.equal(blocked(a, b), false);
  severed = true;
  for (const line of lines) line.destroy();
  await until(() => blocked(a, b), 'too old to trust', 4000);
  assert.equal(cut(a, b), false, 'hidden, but no friendship is ended for what cannot be read');
  await until(() => name() === '', 'and the name is left out');
  one.chat('anybody?');
  await one.error('muted');
  severed = false;
  await until(() => !blocked(a, b), 'read again', 8000);
  await until(() => name() === 'x', 'named again');
  await s.stop();
  way.close();
});

test('a blocked pair sees the car, not the name, number and code; nothing that would mark a guest', async () => {
  const [a, b, c, d, e, f] = [
    ...[await account(), await account(), await account()],
    ...[await account(), await account(), await account()],
  ];
  const { s, blocked, cut } = await city({ url, everySeconds: 0.1 });
  // a blocks b by their code; c blocks d, then a guest, by the code of a visit; e blocks f, a friend, by such a code
  await db.query(`insert into social.friendship (requester_id, addressee_id, state) values ($1, $2, 'accepted')`, [
    e,
    f,
  ]);
  await block(a, b);
  await block(c, d, 'sealed-d');
  await block(e, f, 'sealed-f');
  const tokens = [a, b, c, `guest:${d}`, e, f];
  const lines: (Awaited<ReturnType<typeof player>> & { id: number })[] = [];
  for (const token of tokens) {
    const line = await player(token!, s.port);
    lines.push({ ...line, id: (await line.welcome()).id });
  }
  const [A, B, C, D, E, F] = lines;
  const sees = (viewer: (typeof lines)[number], of: (typeof lines)[number]) =>
    viewer.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).findLast((l) => l.id === of.id);
  const real = (of: (typeof lines)[number]) => of.slow.flatMap((m) => (m.type === 'welcome' ? [m.plate] : []))[0];
  const told = async (viewer: (typeof lines)[number], of: (typeof lines)[number]) => {
    const l = await until(() => sees(viewer, of), 'seen');
    // a number is always there: their own, or for one who is hidden a made-up one
    assert.match(l.plate!, /^01 /);
    return [l.name, l.plate === real(of), l.code?.startsWith('veil-') ? 'veil' : !!l.code];
  };
  const all = ['x', true, true];
  // like any guest: no name, a number that is not theirs, and the code of this visit, to report by
  const none = ['', false, 'veil'];
  assert.deepEqual([await told(A, B), await told(B, A)], [none, none]);
  // the guest is not marked for whoever blocked them; they do not learn who the other is
  assert.deepEqual([await told(C, D), await told(D, C)], [all, none]);
  // a stored friend is hidden both ways, and the friendship is not ended: it would say whose code it was
  assert.deepEqual([await told(E, F), await told(F, E), blocked(e, f), cut(e, f)], [none, none, true, false]);
  assert.deepEqual([cut(a, b), cut(c, d)], [true, true]);
  // a blocked driver's horn is not heard, though the car and its brake lights are seen; anybody else hears it
  const flags = new Map<string, number>();
  for (const viewer of [A, C])
    viewer!.ws.addEventListener('message', (m) => {
      for (const o of readSnapshot(m.data as ArrayBuffer)?.others ?? [])
        flags.set(`${viewer!.id}:${o.id}`, (flags.get(`${viewer!.id}:${o.id}`) ?? 0) | o.flags);
    });
  const heard = (viewer: (typeof lines)[number]) => flags.get(`${viewer!.id}:${B!.id}`) ?? 0;
  let seq = 0;
  const press = (bits: number) =>
    B!.ws.send(writeInput({ seq: ++seq, gas: 0, steer: 0, flags: bits, x: 0, y: 0, z: 0, yaw: 0 }));
  await until(() => {
    press(Flag.Horn | Flag.Brake);
    return heard(C!) & Flag.Horn && heard(A!) & Flag.Brake;
  }, 'the horn');
  assert.equal(heard(A!) & Flag.Horn, 0);
  // one made-up number on a hidden driver's car and on the car they get out of; others see the real one
  const parked = (viewer: (typeof lines)[number]) =>
    viewer.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).findLast((l) => l.kind === 'parked');
  await until(() => {
    press(Flag.OnFoot);
    return parked(A) && parked(C);
  }, 'the parked car');
  assert.deepEqual([parked(A)!.plate, parked(C)!.plate], [sees(A!, B!)!.plate, real(B!)]);
  assert.notEqual(parked(A)!.plate, real(B!));
  // on foot the same bit is a gesture, seen by the one who blocked too
  await until(() => {
    press(Flag.OnFoot | Flag.Horn);
    return heard(A!) & Flag.Horn;
  }, 'the gesture');
  await db.query('delete from iam.block where account_id = $1', [a]);
  await db.query(`select pg_notify('moderation', $1)`, [a]);
  await until(() => sees(B, A)?.name === 'x', 'told again once the block is gone');
  await s.stop();
});

test('a report carries what its reporter heard, written by the server', async () => {
  const [speaker, reporter, away] = [await account(), await account(), await account()];
  const { s } = await city({ url, everySeconds: 0.1 });
  const [one, two] = [await player(speaker, s.port), await player(reporter, s.port)];
  await new Promise((r) => setTimeout(r, 300));
  one.chat('first');
  await until(() => two.heard().includes('first'), 'heard');
  const file = async (by: string) => {
    const r = await db.query(
      `insert into social.report (reporter_id, target_account_id, subject, category) values ($1, $2, 'message', 'insult')
       returning id`,
      [by, speaker],
    );
    await db.query(`select pg_notify('report', $1)`, [r.rows[0].id]);
    return r.rows[0].id as string;
  };
  const lines = async (id: string) =>
    (
      (await db.query('select heard from social.report where id = $1', [id])).rows[0].heard as { text: string }[] | null
    )?.map((l) => l.text) ?? null;
  const carries = async (id: string, texts: string[]) => {
    for (const end = Date.now() + 3000; Date.now() < end; await new Promise((r) => setTimeout(r, 50)))
      if (JSON.stringify(await lines(id)) === JSON.stringify(texts)) return;
    assert.deepEqual(await lines(id), texts);
  };
  const mine = await file(reporter);
  await carries(mine, ['first']);
  await breath();
  await one.tell('second');
  await until(() => two.heard().includes('second'), 'heard');
  // said again: what is there stays, what is new joins it once
  await db.query(`select pg_notify('report', $1)`, [mine]);
  await carries(mine, ['first', 'second']);
  // who heard nothing sends nothing with a report
  const theirs = await file(away);
  await db.query(`select pg_notify('report', $1)`, [mine]);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await lines(theirs), null);
  await s.stop();
});

test('a trade lock keeps gifts and sales back, and nothing else', async () => {
  const a = await account();
  await sanction(a, 'trade_lock');
  const one = await player(a);
  const refused = () =>
    one.slow.flatMap((m) => (m.type === 'play' ? m.events.flatMap((e) => (e.type === 'refused' ? [e.code] : [])) : []))
      .length;
  const unheard = () => one.slow.filter((m) => m.type === 'error' && m.code === 'nobody-listens').length;
  const gift = { type: 'social', do: 'gift', id: 1, amount: 1000 } as const;
  one.say({ type: 'play', cmd: gift });
  one.say({ type: 'play', cmd: { type: 'property', do: 'sell', building: 'x' } });
  await until(() => refused() === 2, 'both refused');
  // what is not trade goes on to whoever handles it (nobody does here)
  one.say({ type: 'play', cmd: { type: 'me' } });
  await until(() => unheard() === 1, 'passed on');
  const other = await player(await account());
  other.say({ type: 'play', cmd: { ...gift, id: (await one.welcome()).id } });
  await until(
    () => other.slow.some((m) => m.type === 'play' && m.events.some((e) => 'code' in e && e.code === 'no-friend-near')),
    'nothing reaches the locked one',
  );
  other.ws.close();
  await db.query('update social.sanction set revoked_at = now() where account_id = $1', [a]);
  await db.query(`select pg_notify('moderation', $1)`, [a]);
  await until(
    async () => {
      one.say({ type: 'play', cmd: gift });
      await pause();
      return unheard() > 1;
    },
    'allowed once lifted',
    5000,
  );
  one.ws.close();
});

test('the number made up for a hidden driver stays when whoever blocked them comes again', async () => {
  const [a, b] = [await account(), await account()];
  await db.query('insert into iam.block (account_id, blocked_id) values ($1, $2)', [a, b]);
  const two = await player(b);
  const { id } = await two.welcome();
  const plate = async () => {
    const one = await player(a);
    const seen = await until(
      () => one.slow.flatMap((m) => (m.type === 'seen' ? m.list : [])).find((l) => l.id === id),
      'seen',
    );
    one.ws.close();
    await pause();
    return seen.plate;
  };
  const first = await plate();
  assert.match(first!, /^01 /);
  assert.equal(await plate(), first);
  two.ws.close();
});

test('a ticket from before a sign-out does not push off the line opened after it', async () => {
  const a = await account();
  const s = await startServer({
    chatAfter: 0,
    host: '127.0.0.1',
    port: 0,
    maxPlayers: 4,
    city: 't',
    spawn: [0, 0, 0, 0],
    // the token says when the ticket was signed
    identify: async (issued) => ({ account: a, guest: false, name: 'x', adult: true, issued: Number(issued) }),
    features: [moderationFeature({ url, everySeconds: 1000 })],
  });
  const line = async (issued: number) => {
    const c = await connect(s.port);
    c.hello(String(issued));
    return c;
  };
  const now = Math.floor(Date.now() / 1000);
  const first = await line(now - 5);
  await first.welcome();
  await new Promise((ok) => setTimeout(ok, 1000)); // the listener is there a moment after the start
  await db.query(`select pg_notify('moderation', $1)`, [`out:${a}`]);
  await first.error('signed-out');
  const again = await line(now + 5);
  await again.welcome();
  const late = await line(now - 5);
  await late.error('signed-out');
  assert.equal(
    late.slow.some((m) => m.type === 'welcome'),
    false,
  );
  again.say({ type: 'chat', text: 'still here' });
  await until(() => again.slow.some((m) => m.type === 'chat' && m.text === 'still here'), 'heard');
  assert.equal(
    again.slow.some((m) => m.type === 'error'),
    false,
  );
  again.ws.close();
  await s.stop();
});
