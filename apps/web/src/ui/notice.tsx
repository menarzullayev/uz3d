// Why the line to the city is shut, when waiting will not open it again. Loaded only when that happens.
import { type Lang, translate } from '@uz3d/i18n';
import { Sheet, show } from './sheet.tsx';

export type Stopped = 'elsewhere' | 'closed' | 'old';

export function openNotice(lang: Lang, why: Stopped): void {
  show((close) => (
    <Sheet title={translate(lang, `net.${why}.title`)} closeLabel={translate(lang, 'ui.close')} onClose={close}>
      <p>{translate(lang, `net.${why}.text`)}</p>
      {why !== 'closed' && (
        <button type="button" className="uz-btn uz-btn--primary" onClick={() => location.reload()}>
          {translate(lang, `net.${why}.action`)}
        </button>
      )}
    </Sheet>
  ));
}
