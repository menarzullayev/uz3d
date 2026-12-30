// The page of the first scene (0003.A69-A76): the picture of the place at once (scene.css, public/landing/boot.js), the
// live frame under it once it stands, one «Öynaş», the card with the date of birth, and for who comes back a line and
// «Davom etiş». The phases are the game's (scene/index.ts); this page says `asking` and `boarding`.
import { nextShow, showAt } from '@uz3d/core/rules/shows';
import { HTML_LANG, type Key, LANG_NAMES, type Lang, type Params, translate } from '@uz3d/i18n';
import type { Phase, Scene } from '../scene/index.ts';
import { chosenQuery } from './settings.ts';

/** Tashkent keeps one time all year. */
const TASHKENT = 5 * 3_600_000;
const dayOf = (ms: number) => Math.floor((ms + TASHKENT) / 86_400_000);
/** Seconds of CSS in which the page leaves the picture (scene.css). */
const LEAVE = 0.6;

/** What is said to who comes back: when they stopped, and when the fireworks are. */
export function news(lang: Lang, played: number, now: number): string[] {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const days = dayOf(now) - dayOf(played);
  const stopped = t(days < 1 ? 'scene.back.today' : days === 1 ? 'scene.back.yesterday' : 'scene.back.before');
  if (showAt('fireworks', now)) return [stopped, t('scene.show.now')];
  const at = nextShow('fireworks', now);
  const time = new Date(at + TASHKENT).toISOString().slice(11, 16);
  return [stopped, t(dayOf(at) === dayOf(now) ? 'scene.show.today' : 'scene.show.tomorrow', { time })];
}

export interface PageParts {
  /** When this device last played, ms; 0: never, and the page greets a newcomer. */
  played: number;
  now: number;
  /** «Öynaş» was pressed before this script came. */
  pressed: boolean;
  /** Draws the card that asks the age into `box` and calls `enter` for who may go in. Without it nothing is asked. */
  card?(box: HTMLElement, enter: () => void): void;
  /** Called once, as one goes in. */
  entered(): void;
}

export function showScenePage(lang: Lang, o: PageParts) {
  const dialog = document.getElementById('scene') as HTMLDialogElement;
  const view = dialog.ownerDocument.defaultView!;
  const get = <T extends HTMLElement = HTMLElement>(id: string) => dialog.querySelector<T>(`#scene-${id}`)!;
  const t = (key: Key) => translate(lang, key);
  const [play, welcome, box] = [get<HTMLButtonElement>('play'), get('welcome'), get('card')];

  const languages = dialog.querySelector('nav')!;
  for (const l of ['uz', 'ru', 'en'] as const) {
    const link = languages.appendChild(dialog.ownerDocument.createElement('a'));
    link.href = chosenQuery(view.location.search, 'lang', l);
    link.lang = HTML_LANG[l];
    link.textContent = LANG_NAMES[l];
  }
  if (o.played) {
    play.textContent = t('scene.continue');
    const said = get('news');
    said.hidden = false;
    for (const line of news(lang, o.played, o.now))
      said.appendChild(dialog.ownerDocument.createElement('span')).textContent = line;
  }

  let scene: Scene | undefined;
  let live = false;
  /** The phase to say once the live frame stands: nobody gets into a car that is not drawn yet. */
  let next: 'asking' | 'boarding' | undefined;
  const step = () => {
    if (live && next) scene?.go(next);
  };
  const enter = () => {
    next = 'boarding';
    box.hidden = true;
    welcome.hidden = false;
    // the city is still coming: the page says so where one has just pressed
    if (!live) {
      play.textContent = t('load.wait');
      play.setAttribute('aria-busy', 'true');
      // not `disabled`: the focus must stay here
      play.setAttribute('aria-disabled', 'true');
    }
    step();
  };
  const press = () => {
    if (next) return;
    if (!o.card) return enter();
    next = 'asking';
    welcome.hidden = true;
    box.hidden = false;
    o.card(box, enter);
    step();
  };
  play.onclick = press;

  // keys pressed here are the page's: the car behind it stays where it is
  dialog.onkeydown = (e) => e.stopPropagation();
  // and so are those that a tap on the words has dropped on the page
  const stray = (e: KeyboardEvent) => !(e.target as Element).closest?.('dialog') && e.stopPropagation();
  view.addEventListener('keydown', stray, true);
  // nothing lies under it to go back to
  dialog.addEventListener('cancel', (e) => e.preventDefault());

  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    view.removeEventListener('keydown', stray, true);
    failure.disconnect();
    dialog.classList.add('is-gone');
    view.setTimeout(() => dialog.close(), LEAVE * 1000);
  };
  // the game could not load: main.ts says so on the loading screen, which the page must not cover
  const wait = dialog.ownerDocument.getElementById('wait');
  const failure = new view.MutationObserver(() => {
    if (wait!.textContent === wait!.dataset.failed) {
      dialog.classList.add('is-failed');
      leave();
    }
  });
  if (wait) failure.observe(wait, { childList: true });

  // boot.js has it on the screen already, as an open-less dialog
  dialog.showModal();
  play.focus();
  if (o.pressed) press();

  return {
    start(game: Scene) {
      scene = game;
      step();
    },
    /** The live frame stands under the picture: the picture gives way to it. */
    live() {
      live = true;
      dialog.classList.add('is-live');
      step();
    },
    phase(phase: Phase) {
      if (phase !== 'boarding' && phase !== 'flying' && phase !== 'driving') return;
      if (!left) o.entered();
      leave();
    },
  };
}
