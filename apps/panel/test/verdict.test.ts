// The step that asks before a decision, on a real page: nothing is sent until it is confirmed.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { translate } from '@uz3d/i18n';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

const page = new Window({ url: 'http://localhost/panel/?lang=en' });
for (const name of ['window', 'document', 'location', 'localStorage', 'navigator', 'HTMLElement'] as const)
  Object.defineProperty(globalThis, name, {
    value: name === 'window' ? page : page[name],
    configurable: true,
  });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// vite turns the .tsx into what node runs
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, watch: null },
});
const { Verdict } = (await vite.ssrLoadModule('/src/verdict.tsx')) as typeof import('../src/verdict.tsx');
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');

const host = document.body.appendChild(document.createElement('div'));
const root = createRoot(host);
after(async () => {
  act(() => root.unmount());
  await vite.close();
  await page.happyDOM.close();
});

const $ = <E extends Element = HTMLElement>(query: string) => host.querySelector(query) as unknown as E;
const click = (query: string) => act(() => $<HTMLButtonElement>(query).click());
/** React notices a value only when it is set the way a person's typing sets it. */
const write = (query: string, value: string, event: 'input' | 'change') =>
  act(() => {
    const field = $<HTMLTextAreaElement>(query);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new page.Event(event, { bubbles: true }) as unknown as Event);
  });
const draw = (latest: string, send: (d: unknown) => void) =>
  act(() => root.render(createElement(Verdict, { key: 'case', name: 'Aziz', latest, busy: false, send })));

test('a permanent ban is asked about by name and sent only once confirmed', () => {
  const sent: unknown[] = [];
  draw('r1', (d) => sent.push(d));
  write('select', 'permanent_ban', 'change');
  write('textarea', 'threatened a child', 'input');
  click('form button[type="submit"]');

  const asked = $('.panel-sure legend').textContent!;
  assert.ok(asked.includes('Aziz') && asked.includes(translate('en', 'sanction.kind.permanent_ban')), asked);
  assert.equal(sent.length, 0);
  // Enter pressed again lands on the way back
  assert.equal(document.activeElement?.textContent, translate('en', 'panel.no'));
  act(() => (document.activeElement as HTMLButtonElement).click());
  assert.equal($('.panel-sure'), null);
  assert.equal(sent.length, 0);

  click('form button[type="submit"]');
  click('.uz-btn--danger');
  // a ban for good has no length
  assert.deepEqual(sent, [{ sanction: { kind: 'permanent_ban', reason: 'threatened a child' } }]);
});

test('a newer report takes back what was about to be confirmed', () => {
  const sent: unknown[] = [];
  draw('r1', (d) => sent.push(d));
  click('.panel-verdict > button');
  assert.ok($('.panel-sure'));
  draw('r2', (d) => sent.push(d));
  assert.equal($('.panel-sure'), null);
  // and the focus stays off the button: the message about the new report is higher up
  assert.notEqual(document.activeElement, $('.panel-verdict > button'));
  assert.equal(sent.length, 0);
});
