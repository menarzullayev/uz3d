import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { inCode, inHtml } from './hardcoded.ts';

const root = path.join(import.meta.dirname, '../../..');
/** A page of its own next to a script (garage, previews) is a developer tool, not the game. */
function developerPage(file: string): boolean {
  const name = path.basename(file).replace(/\.[tj]sx?$/, '');
  const where = [path.dirname(file), path.dirname(file) === 'apps/web/src' ? 'apps/web' : ''].filter(Boolean);
  return name !== 'index' && where.some((dir) => fs.existsSync(path.join(root, dir, `${name}.html`)));
}

function files(): string[] {
  const out = ['apps/web/index.html'];
  for (const dir of ['apps/web/src', 'apps/panel/src']) {
    if (!fs.existsSync(path.join(root, dir))) continue;
    for (const f of fs.readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }))
      if (/\.tsx?$/.test(f)) out.push(`${dir}/${f.replaceAll('\\', '/')}`);
  }
  return out.filter((f) => f.endsWith('index.html') || !developerPage(f));
}

test('no player-facing text is written into code', () => {
  const found = files().flatMap((file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const texts = file.endsWith('.html') ? inHtml(source) : inCode(source);
    return texts.map((t) => `${file}: ${t}`);
  });
  assert.deepEqual(found, [], 'use a key from packages/i18n (translate) instead of the text');
});

test('the finder sees text on every way to the screen', () => {
  const see = (code: string) => inCode(code);
  assert.deepEqual(see("e.textContent = ok ? 'Start' : 'Stop'"), ['Start', 'Stop']);
  assert.deepEqual(see("e.title += name ?? 'Guest'"), ['Guest']);
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the code under inspection has a template literal
  assert.deepEqual(see('e.textContent = `${n} cars`'), ['cars']);
  assert.deepEqual(see("e.setAttribute('aria-label', 'Close')"), ['Close']);
  assert.deepEqual(see("ctx.fillText('Game over', 0, 0); el.append('Buy now'); alert('Start game')"), [
    'Game over',
    'Buy now',
    'Start game',
  ]);
  assert.deepEqual(see("const item = { label: 'Buy car', id: 'buy' }"), ['Buy car']);
  assert.deepEqual(see('const a = <b title="Close">Hello {who}</b>'), ['Close', 'Hello']);
  assert.deepEqual(see("const q = /'/.test(x) ? '' : 'Salom'; e.textContent = q ? 'Salom' : ''"), ['Salom']);
  assert.deepEqual(see("const a: string = 'Toşkent'"), ['Toşkent']);
});

test('the finder leaves developer text and keys alone', () => {
  const code = `
    // Boşidan in a comment is fine
    const id = 'car:changed', url = 'https://x.y/z', feature = { name: 'ui' };
    e.textContent = t('hud.car');
    e.textContent = String(n);
    e.innerHTML = '<div class="box"></div>';
    console.warn('Toşkent tile missing');
    throw new Error('Toşkent data missing');`;
  assert.deepEqual(inCode(code), []);
});

test('the finder reads pages', () => {
  const html = `<style>a{content:"Ha yoq"}</style><button title="Rang" data-i18n="hud.paint">Rang</button>
    <button data-i18n="hud.car">Boshqa</button><div data-i18n="help.drive">W A S D yoki strelkalar: haydaş</div>
    <input placeholder='Ism'><input type="button" value="Start"><p>Salom</p>◀`;
  assert.deepEqual(inHtml(html), ['Rang', 'Boshqa', 'Ism', 'Start', 'Salom']);
});
