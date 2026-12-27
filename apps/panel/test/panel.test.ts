// The whole page against a service that answers from memory.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { translate } from '@uz3d/i18n';
import { open } from './page.ts';

const { page, vite } = await open();

const report = (reporter: string, body: string) => ({
  subject: 'behaviour',
  category: 'threat',
  body,
  at: '2026-12-27T10:00:00Z',
  reporter,
  heard: undefined as { at: string; text: string }[] | undefined,
});
const sanction = {
  id: 's1',
  kind: 'text_mute',
  reason: { uz: 'spam' },
  from: '2026-12-27T10:00:00Z',
  until: null,
  revokedAt: null,
};
const row = { id: 'c1', priority: 1, due: '2030-01-01T00:00:00Z', player: 'CODE1', name: 'Mehmon 1', reports: '1' };
const appeal = (id: string, own: boolean) => ({
  id,
  body: 'a joke',
  at: '2026-12-27T10:00:00Z',
  kind: 'suspension',
  reason: {},
  player: `CODE-${id}`,
  name: 'Mehmon 1',
  reports: [report('R1', 'said')],
  total: 73,
  own,
});

const AT = '2026-12-26T09:00:00Z';
const posted: [string, unknown][] = [];
let caseFile = {
  player: 'CODE1',
  name: 'Mehmon 1',
  state: 'open',
  latest: 'r1',
  reports: [report('R1', 'old words')],
  sanctions: [] as unknown[],
};
let refusal: string | undefined;
let full = false;
let bare = false;
let many = false;
let shaped = false;
let away = false;
let game: object | undefined = { ok: true, lines: 3, players: 2, bodies: 9, tickMs: 4.5, failures: 0 };
let machine: object | undefined;
let cards: { status: number; body: object } = { status: 200, body: { players: [], more: false } };
const asked: string[] = [];
Object.assign(globalThis, {
  fetch: async (url: string, o: RequestInit) => {
    const path = url.replace('/api', '');
    if (o.method === 'POST') {
      posted.push([path, JSON.parse(o.body as string)]);
      if (refusal) return new Response(JSON.stringify({ message: refusal }), { status: 409 });
      return new Response(null, { status: 204 });
    }
    asked.push(path);
    if (away && path.startsWith('/health')) throw new TypeError('offline');
    if (path === '/health') return new Response(JSON.stringify({ ok: true }), { status: 200 });
    if (path === '/health/game')
      return game ? new Response(JSON.stringify(game), { status: 200 }) : new Response('<html>', { status: 200 });
    if (path === '/staff/server') return new Response(JSON.stringify(machine ?? {}), { status: machine ? 200 : 404 });
    if (path.startsWith('/staff/players')) return new Response(JSON.stringify(cards.body), { status: cards.status });
    const answer = path.startsWith('/mod/cases/')
      ? caseFile
      : path.startsWith('/mod/appeals')
        ? [appeal('a1', true), appeal('a2', false)]
        : !path.includes('state=done')
          ? (many && path.endsWith('page=0')) || (shaped && path.endsWith('page=2'))
            ? Array.from({ length: 100 }, (_, i) => ({ ...row, id: `o${i}` }))
            : [row]
          : full && path.endsWith('page=0')
            ? Array.from({ length: 100 }, (_, i) => ({ ...row, id: `d${i}`, at: AT }))
            : bare && path.endsWith('page=1')
              ? []
              : [{ ...row, at: AT }];
    if (shaped && path.startsWith('/mod/cases?')) {
      const headers = {
        'x-total-count': '300',
        'x-oldest-unread-kind': 'child_safety',
        'x-oldest-unread-since': new Date(Date.now() - 5.5 * 3_600_000).toISOString(),
      };
      return new Response(JSON.stringify(answer), { status: 200, headers });
    }
    return new Response(JSON.stringify(answer), { status: 200 });
  },
});
page.localStorage.setItem('uz3d.session', 'tok');
const host = document.body.appendChild(document.createElement('div'));
host.id = 'panel';

const { act } = await import('react');
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
await act(async () => {
  await vite.ssrLoadModule('/src/main.tsx');
});
await settle();
after(async () => {
  await vite.close();
  await page.happyDOM.close();
});

const en = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
  translate('en', key, values);
const all = (query: string) => [...host.querySelectorAll(query)] as unknown as HTMLElement[];
const press = async (text: string, within = 'button') => {
  const found = all(within).find((e) => e.textContent?.includes(text));
  assert.ok(found, `no button "${text}" in ${host.textContent}`);
  await act(async () => found.click());
  await settle();
};

test('a newer report stops "no breach": it stands first and the case stays open', async () => {
  await press('CODE1', '.panel-row');
  await press(en('panel.dismiss'));
  assert.ok(all('.panel-sure legend')[0].textContent?.includes('(CODE1)'));
  refusal = 'a newer report';
  const heard = [{ at: '2026-12-27T09:59:00Z', text: '<img src=x> salom' }];
  caseFile = { ...caseFile, latest: 'r2', reports: [...caseFile.reports, { ...report('R2', 'new words'), heard }] };
  await press(en('panel.confirm'));

  assert.deepEqual(posted.at(-1), ['/mod/cases/c1', { seen: 'r1' }]);
  assert.ok(host.textContent?.includes(en('panel.newer')));
  const [first] = all('article .panel-item');
  assert.ok(first.textContent?.includes('new words') && first.querySelector('.panel-new'), first.textContent ?? '');
  // what the server heard stands apart from what the reporter wrote, as text
  const written = first.querySelector('.panel-heard')!;
  assert.ok(written.textContent?.includes(en('panel.heard')) && written.textContent.includes('<img src=x> salom'));
  assert.equal(written.querySelector('img'), null);
  assert.equal(first.querySelector('blockquote')?.textContent, 'new words');
  refusal = undefined;
});

test('a sanction is lifted from a decided case, with a reason, once confirmed', async () => {
  caseFile = { ...caseFile, state: 'decided', sanctions: [sanction] };
  await press(en('panel.decided'));
  await press('CODE1', '.panel-row');
  assert.equal(all('.panel-verdict').length, 0);
  await press(en('panel.overturned'));
  const field = all('textarea')[0] as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, 'by mistake');
    field.dispatchEvent(new page.Event('input', { bubbles: true }) as unknown as Event);
  });
  const before = posted.length;
  await press(en('panel.next'));
  assert.equal(posted.length, before);
  await press(en('panel.confirm'));
  assert.deepEqual(posted.at(-1), ['/mod/sanctions/s1/lift', { reason: 'by mistake' }]);
});

test("one's own appeal cannot be decided; the other says whom it is about and how many reports there are", async () => {
  await press(en('panel.appeals'));
  const [mine, other] = all('li.panel-item').filter((li) => li.querySelector('h2'));
  assert.ok(mine.textContent?.includes(en('panel.appeal.own')));
  assert.equal(mine.querySelectorAll('.panel-acts button').length, 0);
  assert.equal(other.querySelectorAll('.panel-acts button').length, 2);
  assert.ok(other.textContent?.includes(en('panel.basis.part', { shown: 1, total: 73 })), other.textContent ?? '');
  await act(async () => (other.querySelectorAll('.panel-acts button')[0] as HTMLButtonElement).click());
  await settle();
  assert.ok(all('.panel-sure legend')[0].textContent?.includes('(CODE-a2)'));
});

test('decided cases come newest first with their day, a hundred to a page', async () => {
  full = true;
  await press(en('panel.decided'));
  assert.equal(asked.at(-1), '/mod/cases?state=done&page=0');
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(AT));
  assert.ok(all('.panel-row')[0].textContent?.includes(en('panel.at', { date: day })));
  const button = (text: string) => all('.panel-acts button').find((b) => b.textContent === text) as HTMLButtonElement;
  assert.equal(button(en('panel.page.newer')).disabled, true);

  await press(en('panel.page.older'));
  assert.equal(asked.at(-1), '/mod/cases?state=done&page=1');
  assert.equal(button(en('panel.page.older')).disabled, true);
  assert.equal(document.activeElement, all('.panel-row')[0]);
});

test('the chosen tab keeps its list, and a page past the last one hands the focus to the way back', async () => {
  await press(en('panel.page.newer'));
  await press(en('panel.decided'));
  assert.equal(all('.panel-row').length, 100);

  bare = true;
  await press(en('panel.page.older'));
  assert.equal(all('.panel-row').length, 0);
  assert.equal(document.activeElement?.textContent, en('panel.page.newer'));
});

test('open cases go on page by page: none is out of reach behind a full page', async () => {
  many = true;
  await press(en('panel.cases'), '.panel-tabs button');
  assert.equal(asked.at(-1), '/mod/cases?page=0');
  assert.equal(all('.panel-row').length, 100);
  await press(en('panel.page.next'));
  assert.equal(asked.at(-1), '/mod/cases?page=1');
  assert.equal(all('.panel-row').length, 1);
  await press(en('panel.page.prev'));
  assert.equal(all('.panel-row').length, 100);
  many = false;
});

test("how many cases and how long the oldest unread one waits stand above them, children's cases apart", async () => {
  const tabs = () => all('.panel-tabs button').map((b) => b.textContent);
  // a service that says nothing about the whole list cannot tell children's cases apart: there is no such tab
  assert.ok(!tabs().includes(en('panel.child')));
  shaped = true;
  await press(en('panel.decided'), '.panel-tabs button');
  await press(en('panel.cases'), '.panel-tabs button');
  const above = () => all('.panel-queue > p')[0].textContent ?? '';
  assert.ok(above().includes(en('panel.total', { n: 300 })), above());
  const oldest = { category: en('near.category.child_safety'), age: en('panel.hours', { hours: 5 }) };
  assert.ok(above().includes(en('panel.oldest', oldest)), above());
  await press(en('panel.page.next'));
  await press(en('panel.page.next'));
  assert.equal(asked.at(-1), '/mod/cases?page=2');
  // a full last page: only the total says that nothing follows
  assert.equal(all('.panel-row').length, 100);
  const next = all('.panel-acts button').find((b) => b.textContent === en('panel.page.next')) as HTMLButtonElement;
  assert.equal(next.disabled, true);
  await press(en('panel.child'), '.panel-tabs button');
  assert.equal(asked.at(-1), '/mod/cases?kind=child_safety&page=0');
  await press(en('panel.decided'), '.panel-tabs button');
  assert.ok(!above().includes(en('panel.oldest', oldest)), above());
  shaped = false;
});

test('the server section says who is in the game and that a silent game server is down', async () => {
  await press(en('panel.server'), '.panel-tabs button');
  const rows = () => all('.panel-server dd').map((d) => d.textContent);
  assert.deepEqual(rows(), [
    en('panel.server.up'),
    en('panel.server.up'),
    '2',
    '3',
    en('panel.server.ms', { ms: 4.5, budget: 67 }),
    '0',
  ]);
  assert.equal(all('.panel-server [data-down]').length, 0);
  const line = () => all('.panel-status')[0]?.textContent ?? '';
  assert.ok(line().includes(en('panel.server.fine')), line());

  game = { ...game, tickMs: 90, failures: 2 };
  await press(en('panel.refresh'));
  assert.ok(rows()[4]?.includes(en('panel.server.slow')));
  assert.equal(all('.panel-server [data-down]').length, 2);

  game = undefined; // a web server without the route answers with a page
  await press(en('panel.refresh'));
  assert.deepEqual(rows(), [en('panel.server.up'), en('panel.server.down')]);
  assert.ok(line().includes(en('panel.server.trouble')), line());

  away = true; // the moderator's own network: not told as two servers down
  await press(en('panel.refresh'));
  assert.equal(line(), en('panel.server.away'));
  assert.equal(all('.panel-server').length, 0);
});

test('the machine under the servers is told, and a disk nearly full is said in words', async () => {
  away = false;
  game = undefined;
  const gib = 2 ** 30;
  machine = {
    cores: 4,
    load: [1.25, 1, 1],
    memory: { total: 16 * gib, free: 8 * gib },
    disk: { total: 100 * gib, free: 5 * gib },
    database: 300 * 2 ** 20,
  };
  await press(en('panel.refresh'));
  const rows = all('.panel-server dd').map((d) => d.textContent);
  const gb = (n: number) => en('panel.gb', { n });
  assert.deepEqual(rows.slice(2), [
    en('panel.server.load.of', { load: '1.3', cores: 4 }),
    en('panel.server.free', { free: gb(8), total: gb(16) }),
    `${en('panel.server.free', { free: gb(5), total: gb(100) })} — ${en('panel.server.low')}`,
    en('panel.mb', { n: 300 }),
  ]);
});

test('a player is found by a name or a code; nobody and too many searches have their own words', async () => {
  await press(en('panel.players'), '.panel-tabs button');
  assert.equal(all('.panel-head button').length, 0, 'nothing to refresh');
  const before = asked.length;
  const field = all('.panel-players input')[0] as HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!;
  const search = async (typed: string) => {
    await act(async () => {
      set.call(field, typed);
      field.dispatchEvent(new page.Event('input', { bubbles: true }) as unknown as Event);
    });
    await press(en('panel.players.find'));
  };
  const told = () => all('.panel-players .panel-status')[0].textContent;
  assert.equal(asked.length, before, 'the tab alone asks nothing: every look is written down');

  const player = { name: 'Öyinçi 1234', state: 'active', code: 'ABCDEFGH23', reports: 2, sanctions: [sanction] };
  cards = { status: 200, body: { players: [player], more: true } };
  await search('  Öyinçi   1234 ');
  assert.equal(asked.at(-1), `/staff/players?name=${encodeURIComponent('Öyinçi 1234')}`);
  assert.equal(told(), en('panel.players.found', { n: 1 }));
  const card = all('.panel-players li')[0].textContent ?? '';
  assert.ok(
    card.includes(en('panel.players.state.active')) && card.includes(en('panel.players.reports', { n: 2 })),
    card,
  );
  assert.ok(card.includes(en(`sanction.kind.${sanction.kind}` as 'sanction.kind.warning')), card);
  assert.ok(host.textContent?.includes(en('panel.players.more')));

  const looked = asked.length;
  await search('#3F9A2C');
  assert.equal(asked.length, looked, 'a case label is not a code: not asked, so not counted against the limit');
  assert.equal(told(), en('panel.players.label'));

  cards = { status: 404, body: { message: 'no such player' } };
  await search('abcdefgh23');
  assert.equal(asked.at(-1), '/staff/players?code=ABCDEFGH23');
  assert.equal(told(), en('panel.players.none'));
  assert.equal(all('.panel-players li').length, 0, 'the last card does not stand for this answer');

  cards = { status: 429, body: {} };
  await search('ABCDEFGH23');
  assert.equal(told(), en('panel.too-many'));

  cards = { status: 403, body: { message: 'sign in again first' } };
  await search('ABCDEFGH23');
  assert.equal(all('.panel-players').length, 0);
  assert.ok(host.textContent?.includes(en('panel.stale')));

  const sent = asked.length;
  await press(en('panel.refresh'));
  assert.equal(all('.panel-players input').length, 1, 'signed in again, the search is back');
  assert.equal(asked.length, sent, 'and nothing was looked up by itself');
});
