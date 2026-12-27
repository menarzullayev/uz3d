// Every text a player sees: looked up by key, never written into code.
import { format, type Params } from './format.ts';
import en from './messages/en.ts';
import ru from './messages/ru.ts';
import uz from './messages/uz.ts';
import { toCyrillic, toOldLatin } from './script.ts';

export type { Params } from './format.ts';
export { fold, toCyrillic, toOldLatin } from './script.ts';

export type Key = keyof typeof uz;
export const LANGS = ['uz', 'uz-latn', 'uz-cyrl', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];
/** Each language in its own words, for the chooser. */
export const LANG_NAMES: Record<Lang, string> = {
  uz: 'Özbekça',
  'uz-latn': 'Oʻzbekcha',
  'uz-cyrl': 'Ўзбекча',
  ru: 'Русский',
  en: 'English',
};
/** For the `lang` attribute of the page. */
export const HTML_LANG: Record<Lang, string> = {
  uz: 'uz',
  'uz-latn': 'uz-Latn',
  'uz-cyrl': 'uz-Cyrl',
  ru: 'ru',
  en: 'en',
};

const CONVERT: Partial<Record<Lang, (s: string) => string>> = { 'uz-latn': toOldLatin, 'uz-cyrl': toCyrillic };
const TABLES: Record<'uz' | 'ru' | 'en', Record<Key, string>> = { uz, ru, en };

export const isKey = (v: string): v is Key => Object.hasOwn(uz, v);

export function translate(lang: Lang, key: Key, params: Params = {}): string {
  const base = lang === 'ru' || lang === 'en' ? lang : 'uz';
  return format(TABLES[base][key], params, base, CONVERT[lang]);
}

/** Uzbek data such as street names, shown in the script of the language. Russian and English keep it as it is. */
export function inScript(lang: Lang, text: string): string {
  return CONVERT[lang]?.(text) ?? text;
}

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

/** @param asked from the address bar, @param stored the earlier choice, @param browser navigator.languages */
export function detectLang(asked: string | null, stored: string | null, browser: readonly string[]): Lang {
  if (isLang(asked)) return asked;
  if (isLang(stored)) return stored;
  for (const tag of browser) {
    const [language, script] = tag.toLowerCase().split('-');
    if (language === 'uz') return script === 'cyrl' ? 'uz-cyrl' : 'uz';
    if (language === 'ru' || language === 'en') return language;
  }
  return 'uz';
}
