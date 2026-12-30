import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account } from '../../src/net/account.ts';
import { accounts, keptSession } from '../../src/net/ticket.ts';

/** This browser's storage, and an account service that knows guests and their ages. */
function visit(stored: Record<string, string> = {}, up = true) {
  const kept = keptSession(
    () =>
      ({
        getItem: (k: string) => stored[k] ?? null,
        setItem: (k: string, v: string) => void (stored[k] = v),
        removeItem: (k: string) => void delete stored[k],
      }) as unknown as Storage,
  );
  const asked: string[] = [];
  let guests = 0;
  const ask = (async (address: string, o: RequestInit) => {
    const path = address.replace('http://api', '');
    const bearer = (o.headers as Record<string, string>).authorization ?? '-';
    asked.push(`${path} ${bearer}`);
    if (!up) throw new Error('offline');
    if (path === '/auth/guest') return Response.json({ token: `guest-${++guests}` }, { status: 201 });
    if (bearer === '-') return Response.json({ message: 'no session' }, { status: 401 });
    if (path === '/game/ticket') return Response.json({ ticket: 'ticket', guest: true });
    return Response.json({ code: 'c', name: '', state: 'guest', age: 'adult', declared: true });
  }) as typeof fetch;
  let changes = 0;
  const service = account({ api: 'http://api', kept, ids: {}, changed: () => changes++, ask, locks: undefined });
  return { service, kept, asked, ask, changes: () => changes };
}

test('a date said before the game line is open makes the guest it belongs to, and the line goes on as that guest', async () => {
  const v = visit();
  assert.equal(await v.service.me(), undefined);
  assert.equal(v.asked.length, 0, 'who only looks at the page is no guest yet');
  const said = await v.service.declareAge('1990-05-01');
  assert.equal(said.ok, true);
  assert.deepEqual(v.asked, ['/auth/guest -', '/me/age Bearer guest-1']);
  assert.equal(v.changes(), 1);
  // The menu goes on as the guest just made: it is no other account.
  assert.deepEqual(
    await v.service.request('GET', '/me/sanctions').then((r) => (typeof r === 'string' ? r : r.status)),
    200,
  );
  assert.equal((await v.service.declareAge('1990-05-01')).ok, true);
  await accounts('http://api', v.kept, v.ask, undefined)();
  assert.equal(v.asked.at(-1), '/game/ticket Bearer guest-1');
  assert.equal(v.asked.filter((a) => a.startsWith('/auth/guest')).length, 1, 'one guest, not two');
});

test('no guest is made where there is a session, nor in place of a real account whose session has ended', async () => {
  const guest = visit({ 'uz3d.session': 'mine' });
  await guest.service.declareAge('1990-05-01');
  assert.deepEqual(guest.asked, ['/me/age Bearer mine']);
  const real = visit({ 'uz3d.signed-in': '1' });
  assert.deepEqual(await real.service.declareAge('1990-05-01'), { ok: false, why: 'failed' });
  assert.deepEqual(real.asked, ['/me/age -']);
});

test('a service that is away keeps nothing and says so', async () => {
  const v = visit({}, false);
  assert.deepEqual(await v.service.declareAge('1990-05-01'), { ok: false, why: 'failed' });
  assert.deepEqual([v.kept.get(), v.changes()], [undefined, 0]);
});
