// The page in the player's language. Elements name their keys: data-i18n (text), data-i18n-title, -label, -alt, -placeholder.
import { detectLang, HTML_LANG, isKey, isLang, type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import type { Feature } from '../engine/feature.ts';
import { startHud } from './hud.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** `key` of packages/i18n; an unknown one is shown as it is. */
    i18n: { t(key: string, values?: Params): string };
    /** The player's language, for data that is not a key: inScript(lang, street). */
    lang: Lang;
  }
}

const STORED = 'uz3d.lang';
const PLACES = [
  ['data-i18n', (e: HTMLElement, v: string) => void (e.textContent = v)],
  ['data-i18n-title', (e: HTMLElement, v: string) => void (e.title = v)],
  ['data-i18n-label', (e: HTMLElement, v: string) => e.setAttribute('aria-label', v)],
  ['data-i18n-alt', (e: HTMLElement, v: string) => e.setAttribute('alt', v)],
  ['data-i18n-placeholder', (e: HTMLElement, v: string) => e.setAttribute('placeholder', v)],
  // what main.ts shows when the game cannot load
  ['data-i18n-failed', (e: HTMLElement, v: string) => void (e.dataset.failed = v)],
] as const;

export function localizePage(root: ParentNode, lang: Lang): void {
  for (const [attribute, set] of PLACES)
    for (const e of root.querySelectorAll<HTMLElement>(`[${attribute}]`))
      set(e, translate(lang, e.getAttribute(attribute) as Key));
}

/** Storage is closed in some private windows: the game then forgets the choice, nothing else. */
function stored(write?: Lang): string | null {
  try {
    if (write) localStorage.setItem(STORED, write);
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
}

const asked = new URLSearchParams(location.search).get('lang');
const lang = detectLang(asked, stored(isLang(asked) ? asked : undefined), navigator.languages);

// On import, not in start(): features start one after another and the city comes first, while every module is
// imported before any of them. So the loading screen already speaks the player's language.
document.documentElement.lang = HTML_LANG[lang];
localizePage(document, lang);

let hud: ((dt: number) => void) | undefined;

const ui: Feature = {
  name: 'ui',
  after: ['world'], // the map is painted from its streets
  start(ctx) {
    ctx.provide('lang', lang);
    ctx.provide('i18n', { t: (key, values) => (isKey(key) ? translate(lang, key, values) : key) });
    hud = startHud(ctx);
  },
  update: (dt) => hud?.(dt),
};

export default ui;
