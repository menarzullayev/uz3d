// The main menu: over the city before the first drive, and again from the Esc menu. It holds nothing up: the city and
// the car load behind it, so O'ynaş is pressed whenever the player likes.

import type { VehicleKey } from '@uz3d/core/physics/vehicles';
import { type Key, LANG_NAMES, LANGS, type Lang, translate } from '@uz3d/i18n';
import type { Services } from '../engine/feature.ts';
// `garage` is declared there
import type {} from '../vehicles/drive.ts';
import { chosenQuery } from './settings.ts';

export type ModeId = 'free' | 'taxi' | 'delivery' | 'race';

declare module '../engine/feature.ts' {
  interface Services {
    /** `src/play`: the ways to play, texts under `mode.<id>`; `level` is the one that opens a shut mode. */
    modes: { list(): { id: ModeId; open: boolean; level?: number }[]; start(id: ModeId): void };
  }
}

/** Set after the first pay: until then a visitor is shown the way in and nothing else. */
export const PAID_KEY = 'uz3d.paid';
/** When the player was last in the game, ms. */
export const PLAYED_KEY = 'uz3d.played';
const RECENT = 10 * 60_000;

/** Not for a developer's address, and not for a reload or a lost line in the middle of playing. */
export function opensAtStart(search: string, played: string | null, now: number): boolean {
  const q = new URLSearchParams(search);
  if (['still', 'debug', 'play'].some((k) => q.has(k)) || q.get('world') === 'prototype') return false;
  return !(Number(played) > now - RECENT);
}

/** What stands under the way in: nothing for a newcomer, and only what the game has by now. */
export function offered(paid: boolean, modes?: Services['modes'], garage?: Services['garage']) {
  return {
    // shortcut: no race row until there is a race screen to open (R3)
    modes: paid ? (modes?.list().filter((m) => m.id !== 'race') ?? []) : [],
    cars: paid ? (garage?.list() ?? []) : [],
    settings: paid,
  };
}

export interface FrontParts {
  paid: boolean;
  modes?: Services['modes'];
  garage?: Services['garage'];
}

/** Draws the menu's parts into the page's `#front` and opens it, or redraws it when it is open already. */
export function showFront(lang: Lang, parts: () => FrontParts, settings: () => void): void {
  const dialog = document.getElementById('front') as HTMLDialogElement;
  const get = (id: string) => dialog.querySelector<HTMLElement>(`#front-${id}`)!;
  const t = (key: Key, values?: Record<string, string | number>) => translate(lang, key, values);
  const button = (parent: Element, text: string, press: () => void, className = 'uz-btn') => {
    const b = parent.appendChild(document.createElement('button'));
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.onclick = press;
    return b;
  };
  const { paid, modes, garage } = parts();
  const has = offered(paid, modes, garage);

  get('play').onclick = () => dialog.close();
  // keys pressed in the menu are the menu's: the car behind it stays where it is
  dialog.onkeydown = (e) => e.stopPropagation();

  const list = get('modes');
  list.hidden = !has.modes.length;
  list.replaceChildren();
  for (const mode of has.modes) {
    const b = button(list, '', () => {
      dialog.close();
      modes!.start(mode.id);
    });
    b.disabled = !mode.open;
    b.appendChild(document.createElement('b')).textContent = t(`mode.${mode.id}`);
    b.appendChild(document.createElement('span')).textContent =
      mode.open || !mode.level ? t(`mode.${mode.id}.about`) : t('front.locked', { level: mode.level });
  }

  const cars = get('garage') as HTMLLabelElement;
  cars.hidden = has.cars.length < 2;
  const select = cars.querySelector('select')!;
  select.replaceChildren(...has.cars.map((car) => new Option(car.name, car.key)));
  if (has.cars.length) select.value = garage!.current();
  select.onchange = () => garage!.choose(select.value as VehicleKey);

  get('settings').hidden = !has.settings;
  get('settings').onclick = settings;

  // drawn once: the redraw when the game is ready must not take the focused button away
  const langs = get('lang');
  for (const l of langs.childElementCount ? [] : LANGS) {
    // a new language is a new start, as in the Esc menu
    const b = button(langs, LANG_NAMES[l], () => {
      location.search = chosenQuery(location.search, 'lang', l);
    });
    b.lang = l;
    b.setAttribute('aria-pressed', String(l === lang));
  }

  if (dialog.open) return;
  // a button that went away drops the focus on the page: its keys must not drive the car either (as sheet.tsx)
  const stray = (e: KeyboardEvent) => !(e.target as Element).closest?.('dialog') && e.stopPropagation();
  addEventListener('keydown', stray, true);
  dialog.addEventListener('close', () => removeEventListener('keydown', stray, true), { once: true });
  dialog.showModal();
}
