// Why the line to the city is shut, when waiting will not open it again. Loaded only when that happens.
import { type Lang, translate } from '@uz3d/i18n';
import { Sheet, show } from './sheet.tsx';

export type Stopped = 'elsewhere' | 'closed' | 'old' | 'signed-out';

/**
 * `account` opens the account window: to sign in again, or to read why the account is closed and appeal. The other
 * notices start the page again.
 */
export function openNotice(lang: Lang, why: Stopped, account?: () => void): void {
  show((close) => (
    <Sheet title={translate(lang, `net.${why}.title`)} closeLabel={translate(lang, 'ui.close')} onClose={close}>
      <p>{translate(lang, `net.${why}.text`)}</p>
      <button
        type="button"
        className="uz-btn uz-btn--primary"
        onClick={() => {
          if ((why !== 'signed-out' && why !== 'closed') || !account) return location.reload();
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
