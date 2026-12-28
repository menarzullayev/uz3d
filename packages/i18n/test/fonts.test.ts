import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import en from '../src/messages/en.ts';
import ru from '../src/messages/ru.ts';
import uz from '../src/messages/uz.ts';
import { toCyrillic, toOldLatin } from '../src/script.ts';

/** The code points each family declares in its @font-face rules. */
function ranges(): Map<string, [number, number][]> {
  const sheet = fs.readFileSync(path.join(import.meta.dirname, '../src/fonts.css'), 'utf8');
  const out = new Map<string, [number, number][]>();
  for (const [, specifier] of sheet.matchAll(/@import ["']([^"']+)["']/g)) {
    const css = fs.readFileSync(fileURLToPath(import.meta.resolve(specifier)), 'utf8');
    for (const [, face] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const family = /font-family:\s*'([^']+)'/.exec(face)![1];
      const list = out.get(family) ?? [];
      for (const part of /unicode-range:\s*([^;]+);/.exec(face)![1].split(',')) {
        const [from, to = from] = part.trim().slice(2).split('-');
        list.push([Number.parseInt(from.replaceAll('?', '0'), 16), Number.parseInt(to.replaceAll('?', 'F'), 16)]);
      }
      out.set(family, list);
    }
  }
  return out;
}

test('the font carries every letter of every language', () => {
  const source = Object.values(uz).join(' ');
  const alphabets =
    'AaBbDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUuVvXxYyZzÖöĞğŞşÇçʼʻ ЎўҚқҒғҲҳЁёЪъЬьЭэЮюЯяЩщЫы 0123456789.,:;!?«»“”—–№%+×/';
  const text = [alphabets, source, toOldLatin(source), toCyrillic(source), ...Object.values(ru), ...Object.values(en)];
  const families = ranges();
  assert.equal(families.size, 1);
  for (const [family, list] of families) {
    const missing = [...new Set(text.join(''))].filter((c) => {
      const code = c.codePointAt(0)!;
      return !list.some(([from, to]) => code >= from && code <= to);
    });
    assert.deepEqual(missing, [], `${family} lacks ${missing.join('')}`);
  }
});
