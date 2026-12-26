import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { inCode, inHtml } from './hardcoded.ts';

const root = path.join(import.meta.dirname, '../../..');
/** Text that was in the code before this check. Only ever remove lines: new text goes through translations. */
const known: Record<string, string[]> = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'hardcoded.json'), 'utf8'),
);
/** Pages for the developers, not for players. */
const INTERNAL = /[\\/](bench|garage)\.(ts|html)$/;

function files(): string[] {
  const out = ['apps/web/index.html'];
  for (const dir of ['apps/web/src', 'apps/panel/src']) {
    if (!fs.existsSync(path.join(root, dir))) continue;
    for (const f of fs.readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }))
      if (/\.tsx?$/.test(f)) out.push(`${dir}/${f.replaceAll('\\', '/')}`);
  }
  return out.filter((f) => !INTERNAL.test(f));
}

test('no new player-facing text is written into code', () => {
  const found = files().flatMap((file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const texts = file.endsWith('.html') ? inHtml(source) : inCode(source);
    return texts.filter((t) => !known[file]?.includes(t)).map((t) => `${file}: ${t}`);
  });
  assert.deepEqual(found, [], 'use a key from packages/i18n (translate) instead of the text');
});

test('the finder sees what it should and nothing else', () => {
  const code = `
    // Boşidan in a comment is fine
    e.textContent = 'Start';
    e.title = \`\${n} cars\`;
    e.setAttribute('aria-label', "Close");
    const a = 'Toşkent';
    const id = 'car:changed', url = 'https://x.y/z';
    e.textContent = String(n);
    const jsx = <b>Hello there</b>;
    const generic: Array<string> = [];`;
  assert.deepEqual(inCode(code), ['Start', ' cars', 'Close', 'Toşkent', 'Hello there']);
  const html = `<style>a{content:"Ha yoq"}</style><button title="Rang" data-i18n="hud.paint">Rang</button>
    <button data-i18n="hud.car">Boshqa</button><i data-i18n="hud.paint">Rang</i><p>Salom</p>◀`;
  assert.deepEqual(inHtml(html), ['Rang', 'Boshqa', 'Salom']);
});
