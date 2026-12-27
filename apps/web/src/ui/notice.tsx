// Why the line to the city is shut, and what the player can do about it. Loaded only when that happens.
import { type Lang, translate } from '@uz3d/i18n';
import { Sheet, show } from './sheet.tsx';
import type { Stopped } from './stopped.ts';

/**
 * `account` opens the account window: to sign in again, to read why the account is closed and appeal, or to say one's
 * age. A full server is only waited for, so its notice just closes; the other notices start the page again.
 */
export function openNotice(lang: Lang, why: Stopped, account?: () => void): void {
  show((close) => (
    <Sheet title={translate(lang, `net.${why}.title`)} closeLabel={translate(lang, 'ui.close')} onClose={close}>
      <p data-passing={why === 'full' || why === 'adults' || undefined}>{translate(lang, `net.${why}.text`)}</p>
      <button
        type="button"
        className="uz-btn uz-btn--primary"
        onClick={() => {
          // the line keeps trying by itself
          if (why === 'full') return close();
          if ((why !== 'signed-out' && why !== 'closed' && why !== 'adults') || !account) return location.reload();
          // the notice may lie over another window, and only one opens at a time
          for (const d of document.querySelectorAll('dialog')) d.close();
          account();
        }}
      >
        {translate(lang, `net.${why}.action`)}
      </button>
    </Sheet>
  ));
}
