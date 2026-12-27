import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account } from '../../src/net/account.ts';
import { keptSession } from '../../src/net/ticket.ts';

test('a log out the service refuses leaves the session and the account as they were', async () => {
  const items = new Map<string, string>();
  const kept = keptSession(
    () =>
      ({
        getItem: (k: string) => items.get(k) ?? null,
        setItem: (k: string, v: string) => void items.set(k, v),
        removeItem: (k: string) => void items.delete(k),
      }) as Storage,
  );
  kept.set('guest-session');
  let refused = true;
  let changes = 0;
  const menu = account({
    api: '',
    kept,
    ids: {},
    changed: () => changes++,
    ask: async (url) => new Response('{}', { status: String(url) === '/auth/logout' && refused ? 403 : 200 }),
  });
  await menu.me();
  assert.equal(await menu.logout(), 'closed', 'a guest under a sanction');
  assert.equal(kept.get(), 'guest-session');
  assert.equal(changes, 0);
  refused = false;
  assert.equal(await menu.logout(), 'out');
  assert.equal(kept.get(), undefined);
});
