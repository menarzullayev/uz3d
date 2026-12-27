// The page's language: the one asked for in the address, the one chosen in the game, or the browser's.
import { detectLang, type Key, type Params, translate } from '@uz3d/i18n';
import { LANG_KEY, read } from '../../web/src/ui/settings.ts';

export const lang = detectLang(new URLSearchParams(location.search).get('lang'), read(LANG_KEY), navigator.languages);
export const t = (key: Key, values?: Params) => translate(lang, key, values);
// Chrome writes Uzbek dates like English ones; Russian writes them as Uzbek does
const locale = lang === 'en' ? 'en-GB' : 'ru';
const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
export const when = (at: string) => date.format(new Date(at));
const figure = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
export const num = (n: number) => figure.format(n);
export const size = (bytes: number) =>
  bytes < 2 ** 30 ? t('panel.mb', { n: num(bytes / 2 ** 20) }) : t('panel.gb', { n: num(bytes / 2 ** 30) });
export const length = (hours: number) =>
  hours < 24 ? t('panel.hours', { hours }) : t('panel.days', { days: hours / 24 });
