// Why the line to the city is shut, and what the player can do about it. Loaded only when that happens.
import { type Key, LANG_NAMES, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useState } from 'react';
import type { Account, Me, Result } from '../net/account.ts';
import { AgeQuestion } from './account.tsx';
import { type Sanction, shut } from './sanctions.ts';
import { read, YOUNG_KEY } from './settings.ts';
import { Sheet, show } from './sheet.tsx';
import { doorFor, isYoung, noteYoung, type Stopped, youngToday } from './stopped.ts';

interface Door {
  lang: Lang;
  account: Account;
  /** Opens the account window. */
  open(): void;
  close(): void;
}

/** The game starts again in that language: the whole of it, not only this window. */
const speak = (lang: Lang) => {
  const query = new URLSearchParams(location.search);
  query.set('lang', lang);
  location.search = query.toString();
};
const young = () => youngToday(read(YOUNG_KEY), Date.now());

/** The door to an adults-only city: the date is asked before anybody is turned away, and whoever is young is thanked. */
function AdultsDoor({ lang, account, open, close }: Door) {
  const t = (key: Key) => translate(lang, key);
  // null: still asking the service
  const [me, setMe] = useState<Me | undefined | null>(null);
  const [said, setSaid] = useState<Key>();
  const [busy, setBusy] = useState(false);
  const look = () =>
    void account.me().then((m) => {
      noteYoung(m);
      setMe(m);
    });
  useEffect(look, []);
  const hear = (r: Result) => {
    setBusy(false);
    if (r.ok) {
      setSaid(undefined);
      // an adult: the line comes in by itself
      if (r.me.age === 'adult') return close();
      noteYoung(r.me);
      return setMe(r.me);
    }
    setSaid(`account.why.${r.why}`);
    // not the form that was filled for one account, standing under another
    setMe(null);
    look();
  };
  const stands = me === null ? undefined : doorFor(me, young());
  const line = { ask: 'door.test', teen: 'net.adults.teen', text: 'net.adults.text' } as const;
  return (
    <Sheet
      title={t('app.name')}
      closeLabel={t('ui.close')}
      onClose={close}
      stays={
        <div className="uz-seg uz-door__lang">
          {(['uz', 'ru'] as const).map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={lang.startsWith(code)}
              onClick={() => speak(code)}
            >
              {LANG_NAMES[code]}
            </button>
          ))}
        </div>
      }
    >
      <div className="uz-account">
        <p className="uz-door__what">{t('app.tagline')}</p>
        <p data-passing role="status">
          {t(stands ? line[stands] : 'account.loading')}
        </p>
        <p role="status">{said ? t(said) : ''}</p>
        {stands === 'ask' && (
          <AgeQuestion
            lang={lang}
            off={busy}
            go="door.enter"
            note="door.once"
            save={(born) => {
              setBusy(true);
              void account.declareAge(born).then(hear);
            }}
          />
        )}
        {stands === 'text' && (
          <button
            type="button"
            className="uz-btn"
            onClick={() => {
              for (const d of document.querySelectorAll('dialog')) d.close('done');
              open();
            }}
          >
            {t('net.adults.action')}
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
  const door = (service: Account, account: () => void) =>
    show((close) => <AdultsDoor lang={lang} account={service} open={account} close={close} />);
  if (why === 'adults' && account && service) {
    door(service, account);
    return;
  }
  // An account under 12 is closed outright: who answered young at this door gets its kind words. A ban is closed too,
  // and must say so: the door's words are only for a declared young one with no sanction in force.
  if (why === 'closed' && account && service && read(YOUNG_KEY) !== null) {
    void Promise.all([service.me(), service.request('GET', '/me/sanctions')]).then(([me, reply]) => {
      // a list that did not come says nothing about a ban: then it is the plain notice
      const free = typeof reply !== 'string' && reply.status === 200 && !shut(reply.data as Sanction[], Date.now());
      if (isYoung(me) && free) door(service, account);
      else plain();
    });
    return;
  }
  plain();
  function plain() {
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
            for (const d of document.querySelectorAll('dialog')) d.close('done');
            account();
          }}
        >
          {translate(lang, `net.${why}.action`)}
        </button>
      </Sheet>
    ));
  }
}
