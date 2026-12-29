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
  const view = dialog.ownerDocument.defaultView!;
  // The pictures below are asked for as they are scrolled to, so that they do not take the line from the city's files:
  // the browser's own `loading="lazy"` looks so far ahead that it asks for all of them at once.
  const near = new view.IntersectionObserver(
    (seen) => {
      for (const { isIntersecting, target } of seen) {
        if (!isIntersecting) continue;
        const picture = target as HTMLImageElement;
        picture.src = picture.dataset.src!;
        near.unobserve(picture);
      }
    },
    { root: dialog, rootMargin: '25%' },
  );
  // only once one scrolls: the second hour's picture begins right under the button, where nobody sees it yet
  dialog.addEventListener(
    'scroll',
    () => {
      for (const picture of dialog.querySelectorAll('img[data-src]')) near.observe(picture);
    },
    { once: true, passive: true },
  );
  // a tap on the words drops the focus on the page: its keys must not drive the car either, and Enter still goes in
  const stray = (e: KeyboardEvent) => {
    if ((e.target as Element).closest?.('dialog')) return;
    e.stopPropagation();
    if (e.code === 'Enter') dialog.close();
  };
  view.addEventListener('keydown', stray, true);
  // the game could not load: main.ts says so on the loading screen, which the page must not cover
  const wait = dialog.ownerDocument.getElementById('wait');
  const failure = new view.MutationObserver(() => {
    if (wait!.textContent === wait!.dataset.failed) dialog.close('failed');
  });
  if (wait) failure.observe(wait, { childList: true });
  dialog.addEventListener(
    'close',
    () => {
      view.removeEventListener('keydown', stray, true);
      failure.disconnect();
      near.disconnect();
      if (dialog.returnValue === 'failed') return;
      write(LANDED_KEY, '1');
      // gone before the film's feature started: it can still tell the visitor came through here
      dialog.dataset.entered = '';
      enter();
    },
    { once: true },
  );
  dialog.showModal();
  return true;
}
