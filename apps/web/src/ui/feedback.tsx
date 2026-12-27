// «Xato haqida yoziş»: a tester's own sentence, with a picture of the game and the facts of the fault reports beside it.
// Loaded only when somebody opens it.
import { FAULT } from '@uz3d/core/faults';
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useState } from 'react';
import { snapshot, tellUs } from '../faults.ts';
import { Sheet, show } from './sheet.tsx';

/** Blocks, hurts, annoys: the scale of the testers' page (deploy/sinov). */
const LEVELS = [1, 2, 3] as const;

function Feedback({ lang, picture, onClose }: { lang: Lang; picture: string | undefined; onClose(): void }) {
  const t = (key: Key) => translate(lang, key);
  const [level, setLevel] = useState<(typeof LEVELS)[number]>(2);
  const [withPicture, setWithPicture] = useState(true);
  const [state, setState] = useState<'writing' | 'sending' | 'sent' | 'failed'>('writing');
  return (
    <Sheet title={t('feedback.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const field = e.currentTarget.elements.namedItem('text') as HTMLTextAreaElement;
          const text = field.value.trim();
          if (!text) {
            // only spaces pass `required`: emptied, the browser says why nothing happens
            field.value = '';
            field.reportValidity();
            return;
          }
          setState('sending');
          void tellUs(text, level, withPicture ? picture : undefined).then((ok) => setState(ok ? 'sent' : 'failed'));
        }}
      >
        {state !== 'sent' && (
          <>
            <label className="uz-field">
              {t('feedback.text')}
              <textarea className="uz-input" name="text" rows={4} maxLength={FAULT.words} required />
            </label>
            <p>{t('feedback.hint')}</p>
            <fieldset className="uz-seg">
              <legend>{t('feedback.level')}</legend>
              {LEVELS.map((n) => (
                <button key={n} type="button" aria-pressed={n === level} onClick={() => setLevel(n)}>
                  {t(`feedback.level.${n}`)}
                </button>
              ))}
            </fieldset>
            {picture && (
              <>
                <label className="uz-row">
                  <span>{t('feedback.picture')}</span>
                  <input type="checkbox" checked={withPicture} onChange={(e) => setWithPicture(e.target.checked)} />
                </label>
                {withPicture && <img src={picture} alt={t('feedback.picture')} style={{ maxWidth: '100%' }} />}
              </>
            )}
            <p>{t('feedback.goes')}</p>
          </>
        )}
        {/* always there, only its words change: a screen reader says what appears in a line it already knows */}
        <p role="status">{state === 'writing' ? '' : t(`feedback.${state}`)}</p>
        {state !== 'sent' && (
          <button type="submit" className="uz-btn uz-btn--primary" disabled={state === 'sending'}>
            {t('feedback.send')}
          </button>
        )}
      </form>
    </Sheet>
  );
}

export function openFeedback(lang: Lang): void {
  // taken now, before the window stands over the game
  const picture = snapshot();
  show((close) => <Feedback lang={lang} picture={picture} onClose={close} />);
}
