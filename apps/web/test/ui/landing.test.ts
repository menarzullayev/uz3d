import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { isNewcomer, LANDED_KEY, showLanding } from '../../src/ui/landing.ts';

test('a newcomer is one with nothing kept: neither paid, nor played, nor shown the page', () => {
  const kept: Record<string, string> = {};
  const read = (k: string) => kept[k] ?? null;
  assert.equal(isNewcomer(read, 'uz3d.paid', 'uz3d.played', LANDED_KEY), true);
  kept[LANDED_KEY] = '1';
  assert.equal(isNewcomer(read, 'uz3d.paid', 'uz3d.played', LANDED_KEY), false);
});

test('the page as written: the button goes in once, and its keys do not drive', () => {
  const page = new Window();
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  page.document.body.innerHTML = html.slice(html.indexOf('<dialog id="landing"'), html.indexOf('<dialog id="front"'));
  Object.assign(globalThis, { document: page.document });
  let entered = 0;
  assert.equal(
    showLanding(() => entered++),
    true,
  );
  const dialog = page.document.getElementById('landing') as unknown as HTMLDialogElement;
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelectorAll('nav a[href^="?lang="]').length, 3);
  let heard = 0;
  page.addEventListener('keydown', () => heard++);
  const button = page.document.getElementById('landing-play')!;
  button.dispatchEvent(new page.KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
  assert.equal(heard, 0);
  (button as unknown as { click(): void }).click();
  assert.equal(dialog.open, false);
  assert.equal(entered, 1);
});

test('keys stray from the page do not drive, Enter goes in; a failed load is not covered', async () => {
  const page = new Window();
  page.document.body.innerHTML =
    '<div id="wait" data-failed="no"></div><dialog id="landing"><nav></nav><button id="landing-play"></button></dialog>';
  Object.assign(globalThis, { document: page.document });
  let entered = 0;
  const dialog = page.document.getElementById('landing') as unknown as HTMLDialogElement;
  let heard = 0;
  page.addEventListener('keydown', () => heard++);
  const press = (code: string) =>
    page.document.body.dispatchEvent(new page.KeyboardEvent('keydown', { code, bubbles: true }));
  showLanding(() => entered++);
  press('KeyW');
  assert.equal(heard, 0);
  press('Enter');
  assert.deepEqual([dialog.open, entered], [false, 1]);
  press('KeyW');
  assert.equal(heard, 1);
  dialog.returnValue = '';
  showLanding(() => entered++);
  page.document.getElementById('wait')!.textContent = 'no';
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual([dialog.open, entered], [false, 1]);
});
