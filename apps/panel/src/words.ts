// The page's language: the one asked for in the address, the one chosen in the game, or the browser's.
import { detectLang, type Key, type Params, translate } from '@uz3d/i18n';
import { LANG_KEY, read } from '../../web/src/ui/settings.ts';

export const lang = detectLang(new URLSearchParams(location.search).get('lang'), read(LANG_KEY), navigator.languages);
export const t = (key: Key, values?: Params) => translate(lang, key, values);
export const length = (hours: number) =>
  hours < 24 ? t('panel.hours', { hours }) : t('panel.days', { days: hours / 24 });
