import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { detectLang, LANGS, translate } from '../src/index.ts';
import en from '../src/messages/en.ts';
import ru from '../src/messages/ru.ts';
import uz from '../src/messages/uz.ts';

const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();

test('every language has every key with the same placeholders', () => {
  for (const [lang, table] of Object.entries({ ru, en })) {
    assert.deepEqual(Object.keys(table).sort(), Object.keys(uz).sort(), lang);
    for (const [key, text] of Object.entries(uz)) {
      const other = (table as Record<string, string>)[key];
      assert.deepEqual(placeholders(other), placeholders(text), `${lang} ${key}`);
      assert.ok(other.trim(), `${lang} ${key} is empty`);
    }
  }
});

test('plurals carry every form their language needs', () => {
  const need = { uz: ['other'], en: ['one', 'other'], ru: ['one', 'few', 'many', 'other'] };
  for (const [lang, table] of Object.entries({ uz, ru, en })) {
    for (const [key, text] of Object.entries(table)) {
      if (!text.includes(', plural,')) continue;
      for (const form of need[lang as keyof typeof need])
        assert.match(text, new RegExp(`\\b${form} \\{`), `${lang} ${key} lacks ${form}`);
    }
  }
});

test('the Uzbek source is written in the 2026 alphabet', () => {
  for (const [key, text] of Object.entries(uz)) {
    const visible = text.replace(/`[^`]*`|\{\w+/g, '');
    assert.doesNotMatch(visible, /['‘’ʻ]|[Ss]h|[Cc]h/, key);
  }
});

test('translate in all five languages', () => {
  assert.deepEqual(
    LANGS.map((l) => translate(l, 'load.wait')),
    ['Toşkent yuklanmoqda', 'Toshkent yuklanmoqda', 'Тошкент юкланмоқда', 'Ташкент загружается', 'Loading Tashkent'],
  );
});

test('the language is the asked one, then the stored one, then the browser one', () => {
  assert.equal(detectLang('ru', 'en', ['uz']), 'ru');
  assert.equal(detectLang('xx', 'uz-cyrl', ['ru']), 'uz-cyrl');
  assert.equal(detectLang(null, null, ['ru-RU', 'en']), 'ru');
  assert.equal(detectLang(null, null, ['de', 'en-GB']), 'en');
  assert.equal(detectLang(null, null, ['uz-Cyrl-UZ']), 'uz-cyrl');
  assert.equal(detectLang(null, null, ['uz-Latn-UZ']), 'uz');
  assert.equal(detectLang(null, null, ['de']), 'uz');
});

test('no text is joined with +', () => {
  // These files are merged by keeping the lines of both sides (.gitattributes). A text changed twice then shows as a doubled
  // key, which the type check refuses, but halves of a joined text would mix without a word.
  const folder = new URL('../src/messages/', import.meta.url);
  for (const file of fs.readdirSync(folder))
    assert.doesNotMatch(fs.readFileSync(new URL(file, folder), 'utf8'), /['"`]\s*\+\s*['"`]/, file);
});
