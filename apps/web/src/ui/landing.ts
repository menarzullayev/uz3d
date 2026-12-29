// The page a newcomer meets once, while the city loads behind it: a day in Tashkent, one picture an hour. The text is
// in index.html (a search engine reads it); the scrolling is the browser's own, the motion a style sheet's
// (landing.css). The one button stays under the thumb and goes into the game at any moment.
import { HTML_LANG, LANG_NAMES } from '@uz3d/i18n';
import { write } from './settings.ts';

export const LANDED_KEY = 'uz3d.landed';

/** Only somebody who has never played here, and has not seen the page. The address rules of the menu come on top. */
export const isNewcomer = (read: (key: string) => string | null, ...keys: string[]): boolean =>
  keys.every((key) => !read(key));

/** Opens the page's `#landing`; `enter` is called once, by the button or Escape. */
export function showLanding(enter: () => void): boolean {
  const dialog = document.getElementById('landing') as HTMLDialogElement | null;
  if (!dialog) return false;
  // keys pressed here are the page's: the car behind it stays where it is
  dialog.onkeydown = (e) => e.stopPropagation();
  dialog.querySelector<HTMLButtonElement>('#landing-play')!.onclick = () => dialog.close();
  // real links: a search engine follows them to the page in that language
  const languages = dialog.querySelector('nav')!;
  for (const l of languages.childElementCount ? [] : (['uz', 'ru', 'en'] as const)) {
    const link = languages.appendChild(document.createElement('a'));
    link.href = `?lang=${l}`;
    link.lang = HTML_LANG[l];
    link.textContent = LANG_NAMES[l];
  }
  dialog.addEventListener(
    'close',
    () => {
      write(LANDED_KEY, '1');
      enter();
    },
    { once: true },
  );
  dialog.showModal();
  return true;
}
