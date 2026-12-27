// Why the line to the city is shut, and what the player can do about it. Loaded only when that happens.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useState } from 'react';
import type { Account, Me, Result } from '../net/account.ts';
import { AgeQuestion } from './account.tsx';
import { Sheet, show } from './sheet.tsx';
import { doorFor, type Stopped } from './stopped.ts';

interface Door {
  lang: Lang;
  account: Account;
  /** Opens the account window. */
  open(): void;
  close(): void;
}

function AdultsDoor({ lang, account, open, close }: Door) {
  const t = (key: Key) => translate(lang, key);
  // null: still asking the service
  const [me, setMe] = useState<Me | undefined | null>(null);
  const [said, setSaid] = useState<Key>();
  const [busy, setBusy] = useState(false);
  useEffect(() => void account.me().then(setMe), []);
  const hear = (r: Result) => {
    setBusy(false);
    // an adult: the line comes in by itself
    if (r.ok) return r.me.age === 'adult' ? close() : setMe(r.me);
    setSaid(`account.why.${r.why}`);
    void account.me().then(setMe);
  };
  const stands = me === null ? undefined : doorFor(me);
  return (
    <Sheet title={t('net.adults.title')} closeLabel={t('ui.close')} onClose={close}>
      <div className="uz-account">
        <p data-passing>{t(stands ? `net.adults.${stands}` : 'account.loading')}</p>
        <p role="status">{said ? t(said) : ''}</p>
        {stands === 'ask' && (
          <AgeQuestion
            lang={lang}
            off={busy}
            save={(born) => {
              setBusy(true);
              void account.declareAge(born).then(hear);
            }}
          />
        )}
        {(stands === 'teen' || stands === 'text') && (
          <button
            type="button"
            className="uz-btn"
            onClick={() => {
              for (const d of document.querySelectorAll('dialog')) d.close();
              open();
            }}
          >
            {t(stands === 'text' ? 'net.adults.action' : 'account.title')}
          </button>
        )}
      </div>
    </Sheet>
  );
}

/**
 * `account` opens the account window: to sign in again, to read why the account is closed and appeal, or to say one's
 * age. A full server is only waited for, so its notice just closes; the other notices start the page again.
 */
export function openNotice(lang: Lang, why: Stopped, account?: () => void, service?: Account): void {
  if (why === 'adults' && account && service) {
    show((close) => <AdultsDoor lang={lang} account={service} open={account} close={close} />);
    return;
  }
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
