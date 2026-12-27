// Why the line to the city is shut, when waiting will not open it again. Loaded only when that happens.
import { type Lang, translate } from '@uz3d/i18n';
import { Sheet, show } from './sheet.tsx';

export type Stopped = 'elsewhere' | 'closed' | 'old' | 'signed-out';

/** `signIn` is what the signed-out window's button does; the others start the page again. */
export function openNotice(lang: Lang, why: Stopped, signIn?: () => void): void {
  show((close) => (
    <Sheet title={translate(lang, `net.${why}.title`)} closeLabel={translate(lang, 'ui.close')} onClose={close}>
      <p>{translate(lang, `net.${why}.text`)}</p>
      {why !== 'closed' && (
        <button
          type="button"
          className="uz-btn uz-btn--primary"
          onClick={() => {
            if (why !== 'signed-out' || !signIn) return location.reload();
            // the notice may lie over another window, and only one opens at a time
            for (const d of document.querySelectorAll('dialog')) d.close();
            signIn();
          }}
        >
          {translate(lang, `net.${why}.action`)}
        </button>
      )}
    </Sheet>
  ));
}
