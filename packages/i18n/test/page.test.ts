import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('the page is translated as soon as the ui feature is imported, before any feature starts', async () => {
  const wait = { textContent: 'Toşkent yuklanmoqda', getAttribute: () => 'load.wait' };
  const page = {
    documentElement: { lang: 'uz' },
    querySelectorAll: (selector: string) => (selector === '[data-i18n]' ? [wait] : []),
  };
  for (const [name, value] of Object.entries({
    document: page,
    location: { search: '?lang=en' },
    localStorage: { getItem: () => null, setItem: () => {} },
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true });
  // a computed address: the i18n type check must not follow it into the web client
  await import(pathToFileURL(path.join(import.meta.dirname, '../../../apps/web/src/ui/index.ts')).href);
  assert.equal(wait.textContent, 'Loading Tashkent');
  assert.equal(page.documentElement.lang, 'en');
});
