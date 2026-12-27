// The player's account: who is playing, the age question, signing in and out. Loaded only when somebody opens it.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import type { Account, Me, Result } from '../net/account.ts';
import { Sheet, show } from './sheet.tsx';

/** A button for what cannot be taken back: the first press asks, the second does it. */
function Twice({
  label,
  sure,
  danger,
  off,
  act,
}: {
  label: string;
  sure: string;
  danger?: boolean;
  off: boolean;
  act(): void;
}) {
  const [asked, setAsked] = useState(false);
  return (
    <button
      type="button"
      className={`uz-btn ${danger ? 'uz-btn--danger' : 'uz-btn--primary'}`}
      disabled={off}
      onClick={() => {
        setAsked(!asked);
        if (asked) act();
      }}
    >
      {asked ? sure : label}
    </button>
  );
}

function AccountWindow({ lang, account, onClose }: { lang: Lang; account: Account; onClose(): void }) {
  const t = (key: Key) => translate(lang, key);
  // null: still asking the service
  const [me, setMe] = useState<Me | undefined | null>(null);
  const [said, setSaid] = useState<Key>();
  const [born, setBorn] = useState('');
  const [busy, setBusy] = useState(false);
  const [telegram, setTelegram] = useState<() => void>();
  const google = useRef<HTMLDivElement>(null);

  const ask = () => void account.me().then(setMe);
  const hear = (r: Result) => {
    setBusy(false);
    if (r.ok) setMe(r.me);
    setSaid(r.ok ? 'account.done' : `account.why.${r.why}`);
    // another window changed the account: show who it is now
    if (!r.ok && r.why === 'switched') ask();
  };
  const signOut = async () => {
    setBusy(true);
    const how = await account.logout();
    setBusy(false);
    setSaid(how === 'out' ? 'account.out' : how === 'unreached' ? 'account.unreached' : 'account.why.switched');
    ask();
  };

  const known = me !== null;
  // once per window, after the service has said who is here: a sign-in adds to that account and to no other
  useEffect(() => {
    if (!known) return;
    const failed = () => setSaid('account.why.failed');
    if (account.providers.includes('google')) account.google(google.current!, hear).catch(failed);
    if (account.providers.includes('telegram')) account.telegram(hear).then((open) => setTelegram(() => open), failed);
  }, [known]);
  useEffect(ask, []);

  return (
    <Sheet title={t('account.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-account">
        {me === null && <p>{t('account.loading')}</p>}
        {me === undefined && <p>{t('account.none')}</p>}
        {me && (
          <p>
            <b>{me.name}</b>
            <br />
            {t(me.state === 'guest' ? 'account.guest' : 'account.signed')}
          </p>
        )}
        <p role="status">{said ? t(said) : ''}</p>

        {me?.declared && <p>{t(me.age === 'adult' ? 'account.age.adult' : 'account.age.teen')}</p>}
        {me && !me.declared && (
          <section>
            <label className="uz-field">
              {t('account.age')}
              <input
                className="uz-input"
                type="date"
                autoComplete="bday"
                min="1900-01-01"
                max={new Date().toISOString().slice(0, 10)}
                value={born}
                onChange={(e) => setBorn(e.target.value)}
              />
            </label>
            <p>{t('account.age.note')}</p>
            {/* keyed by the date: a changed date is asked about again */}
            <Twice
              key={born}
              label={t('account.age.save')}
              sure={t('account.age.sure')}
              off={busy || !born}
              act={() => {
                setBusy(true);
                void account.declareAge(born).then(hear);
              }}
            />
          </section>
        )}

        {known && account.providers.length > 0 && (
          <section>
            <h3>{t(me && me.state !== 'guest' ? 'account.link' : 'account.signin')}</h3>
            {me?.state === 'guest' && <p>{t('account.guest.note')}</p>}
            <div ref={google} />
            {account.providers.includes('telegram') && (
              <button type="button" className="uz-btn" disabled={!telegram || busy} onClick={telegram}>
                {t('account.telegram')}
              </button>
            )}
          </section>
        )}

        {me &&
          (me.state === 'guest' ? (
            <section>
              <p>{t('account.logout.guest')}</p>
              <Twice label={t('account.logout')} sure={t('account.logout.sure')} danger off={busy} act={signOut} />
            </section>
          ) : (
            <button type="button" className="uz-btn" disabled={busy} onClick={signOut}>
              {t('account.logout')}
            </button>
          ))}
      </div>
    </Sheet>
  );
}

export function openAccount(lang: Lang, account: Account): void {
  show((close) => <AccountWindow lang={lang} account={account} onClose={close} />);
}
