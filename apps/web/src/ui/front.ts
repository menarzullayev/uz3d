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

/** The player as the greeting knows them: the name is the account's, the rest the server's. */
export interface Greeted {
  name?: string;
  level?: number;
  balance?: number;
}

/** What stands beside the way in: nothing for a newcomer, and only what the game has by now. */
export function offered(paid: boolean, modes?: Services['modes'], garage?: Services['garage'], me?: Greeted) {
  return {
    hello: paid && me?.level !== undefined ? me : undefined,
    // shortcut: no race row until there is a race screen to open (R3)
    modes: paid ? (modes?.list().filter((m) => m.id !== 'race') ?? []) : [],
    cars: paid ? (garage?.list() ?? []) : [],
    settings: paid,
  };
}

interface Place {
  x: number;
  y: number;
  z: number;
}

/**
 * Where the menu's camera stands: at the car's front quarter, close and low. A wide screen has the car right of the
 * menu, a tall one has it above; `aspect` is width over height, `time` is in ms, 0 keeps the camera still.
 */
export function showroom(car: Place, yaw: number, aspect: number, time: number): { from: Place; at: Place } {
  const wide = aspect > 1;
  // a slow sway and not a circle: this close, a circle goes through the walls of a narrow street
  const side = yaw + 0.6 + Math.sin(time / 6000) * 0.12;
  const far = wide ? 6 : 8.5;
  const from = { x: car.x + Math.sin(side) * far, y: car.y + (wide ? 1.4 : 1.8), z: car.z + Math.cos(side) * far };
  // aiming to the left of the car puts it right of the middle, further on a wider screen (the menu is wider there
  // too); aiming under it puts it higher
  const left = wide ? 1.4 * aspect : 0;
  const at = {
    x: car.x - Math.cos(side) * left,
    y: car.y + (wide ? 0.8 : -1.8),
    z: car.z + Math.sin(side) * left,
  };
  return { from, at };
}

export interface FrontParts {
  me?: Greeted;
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
  const { paid, modes, garage, me } = parts();
  const has = offered(paid, modes, garage, me);
  const languages = get('langs') as HTMLDetailsElement;
  // Drawn again only when it changes: a redraw must not take the focused card or an open list away.
  const drawn = (part: HTMLElement, what: unknown) => {
    const said = JSON.stringify(what);
    if (part.dataset.drawn === said) return true;
    part.dataset.drawn = said;
    return false;
  };

  get('play').onclick = () => dialog.close();
  // keys pressed in the menu are the menu's: the car behind it stays where it is
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    // Escape shuts the list of languages first, not the whole menu
    if (e.key === 'Escape' && languages.open) {
      e.preventDefault();
      languages.open = false;
      languages.querySelector('summary')!.focus();
    }
  };

  const hello = get('hello');
  hello.hidden = !has.hello;
  if (has.hello) {
    const { name, level, balance } = has.hello;
    const said = [
      name && t('front.hello', { name }),
      t('play.level', { level: level! }),
      balance !== undefined && t('play.money', { amount: balance }),
    ];
    hello.replaceChildren(
      ...said.filter(Boolean).map((text) => {
        const part = document.createElement('span');
        part.textContent = text as string;
        return part;
      }),
    );
  }

  const list = get('modes');
  list.hidden = !has.modes.length;
  if (!drawn(list, has.modes)) list.replaceChildren();
  for (const mode of list.childElementCount ? [] : has.modes) {
    const b = button(list, '', () => {
      dialog.close();
      modes!.start(mode.id);
    });
    b.disabled = !mode.open;
    b.dataset.mode = mode.id; // its picture (hud.css)
    // a browser leaves a half-seen card where it is: the keyboard brings it whole into the row
    b.onfocus = () => b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    b.appendChild(document.createElement('b')).textContent = t(`mode.${mode.id}`);
    b.appendChild(document.createElement('span')).textContent =
      mode.open || !mode.level ? t(`mode.${mode.id}.about`) : t('front.locked', { level: mode.level });
  }

  const cars = get('garage') as HTMLLabelElement;
  cars.hidden = has.cars.length < 2;
  const select = cars.querySelector('select')!;
  if (!drawn(cars, has.cars)) select.replaceChildren(...has.cars.map((car) => new Option(car.name, car.key)));
  if (has.cars.length) select.value = garage!.current();
  select.onchange = () => {
    garage!.choose(select.value as VehicleKey);
    // refused on foot, while driving, or where it does not fit: the list says what the player has
    select.value = garage!.current();
  };

  get('settings').hidden = !has.settings;
  get('settings').onclick = settings;

  // one small button, and the five behind it
  const now = languages.querySelector('summary')!;
  now.textContent = LANG_NAMES[lang];
  now.setAttribute('aria-label', `${t('menu.language')}: ${LANG_NAMES[lang]}`);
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
