// The player's account: who is playing, the age question, signing in and out, their data and its removal. Loaded only
// when somebody opens it.
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import type { Account, Me, Result } from '../net/account.ts';
import type { Link } from '../net/index.ts';
import { bornOn, type Reply, saveFile, why, years } from './my-data.ts';
import { SanctionList } from './sanction-list.tsx';
import { read, YOUNG_KEY } from './settings.ts';
import { Sheet, show } from './sheet.tsx';
import { noteYoung, youngToday } from './stopped.ts';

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
  const last = useRef(0);
  return (
    <button
      type="button"
      className={`uz-btn ${danger ? 'uz-btn--danger' : 'uz-btn--primary'}`}
      disabled={off}
      onClick={(e) => {
        // a double tap or a held key is one press, never the "yes"
        const again = e.timeStamp - last.current < 700;
        last.current = e.timeStamp;
        if (again) return;
        setAsked(!asked);
        if (asked) act();
      }}
    >
      {asked ? sure : label}
    </button>
  );
}

const numbers = (from: number, count: number, step = 1) => Array.from({ length: count }, (_, i) => from + i * step);
const PARTS = ['day', 'month', 'year'] as const;

/** The date of birth, asked once and said back as an age before it is kept for good. */
export function AgeQuestion({
  lang,
  off,
  save,
  go = 'account.age.save',
  note = 'account.age.note',
}: {
  lang: Lang;
  off: boolean;
  save(born: string): void;
  go?: Key;
  note?: Key;
}) {
  const [part, setPart] = useState({ day: '', month: '', year: '' });
  const born = bornOn(part.day, part.month, part.year) ?? '';
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const now = new Date().getFullYear();
  const choices = { day: numbers(1, 31), month: numbers(1, 12), year: numbers(now, now - 1899, -1) };
  return (
    <section>
      {/* three lists and not a date field: that one takes the order of the browser's language, month first in some */}
      <fieldset className="uz-born">
        <legend>{t('account.age')}</legend>
        {PARTS.map((name) => (
          <label key={name} className="uz-field">
            {t(`account.${name}`)}
            <select
              className="uz-input"
              name={name}
              autoComplete={`bday-${name}`}
              value={part[name]}
              onChange={(e) => setPart({ ...part, [name]: e.target.value })}
            >
              <option value="" />
              {choices[name].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        ))}
      </fieldset>
      <p role="alert">{part.day && part.month && part.year && !born ? t('account.age.wrong') : ''}</p>
      <p>{t(note)}</p>
      {/* keyed by the date: a changed date is asked about again */}
      <Twice
        key={born}
        label={t(go)}
        // said back as an age: a slipped year shows at once
        sure={t('account.age.sure', { years: born ? years(born) : 0 })}
        off={off || !born}
        act={() => save(born)}
      />
    </section>
  );
}

interface Props {
  lang: Lang;
  account: Account;
  /** The game line's state: it tells why the service shows nobody. */
  line(): Link['state'] | undefined;
  onClose(): void;
}

function AccountWindow({ lang, account, line, onClose }: Props) {
  /** Days until an account asked to be removed is gone. */
  const [days, setDays] = useState(0);
  const t = (key: Key, values?: Params) => translate(lang, key, { days, ...values });
  /** What the data section has to say, next to its buttons. */
  const [note, setNote] = useState<Key>();
  // null: still asking the service
  const [me, setMe] = useState<Me | undefined | null>(null);
  const [said, setSaid] = useState<Key>();
  const [busy, setBusy] = useState(false);
  const [telegram, setTelegram] = useState<() => void>();
  const google = useRef<HTMLDivElement>(null);
  // Google and Telegram hear of the player only when a sign-in is asked for, not when the window is opened
  const [wanted, setWanted] = useState(false);
  const ways = useRef<HTMLElement>(null);

  // the old account and its buttons go away first: nothing is pressed for an account that is not on the screen
  const ask = () => {
    setMe(null);
    // said about the account that was shown
    setNote(undefined);
    void account.me().then(setMe);
  };
  const hear = (r: Result) => {
    setBusy(false);
    if (r.ok) setMe(r.me);
    if (r.ok) noteYoung(r.me);
    setSaid(r.ok ? 'account.done' : `account.why.${r.why}`);
    // another window changed the account, or the date was already kept: show who it is now
    if (!r.ok && (r.why === 'switched' || r.why === 'age-given')) ask();
  };
  const signOut = async () => {
    setBusy(true);
    const how = await account.logout();
    setBusy(false);
    setSaid(how === 'out' ? 'account.out' : how === 'unreached' ? 'account.unreached' : 'account.why.switched');
    setMe(null);
    // shortcut: the line needs a moment to make the next guest; if it is slower, "try again" is on the screen
    setTimeout(ask, 1500);
  };

  const fail = (reply: Reply) => {
    setBusy(false);
    // another window changed the account, or the session has ended: the section goes, so it is said at the top
    if (reply === 'switched' || (typeof reply !== 'string' && reply.status === 401)) {
      setSaid(why(reply));
      ask();
    } else {
      // "sign in again": the buttons it speaks of are put on the screen
      if (typeof reply !== 'string' && reply.status === 403) setWanted(true);
      setNote(why(reply));
    }
  };
  const download = async () => {
    setBusy(true);
    const reply = await account.request('GET', '/me/export');
    // a file too long for the line arrives as no data: that is not a download
    if (typeof reply === 'string' || reply.status !== 200 || reply.data === undefined) return fail(reply);
    setBusy(false);
    saveFile(reply.data);
    setNote('account.export.done');
  };
  const remove = async ({ code, state }: Me) => {
    setBusy(true);
    const reply = await account.request('POST', '/me/delete', { confirm: code });
    // no answer: it may have been done, and saying it failed could cost the account
    if (reply === 'unreached') {
      setBusy(false);
      setSaid(state === 'guest' ? 'account.delete.unknown.guest' : 'account.delete.unknown');
      return ask();
    }
    if (typeof reply === 'string' || reply.status !== 200) return fail(reply);
    // the service has ended every session: this device forgets its own
    await account.logout();
    setBusy(false);
    // 14 days is the service's wait for a signed-in account, should the answer's body be lost
    const due = Date.parse((reply.data as { due?: string } | undefined)?.due ?? '');
    setDays(due ? Math.round((due - Date.now()) / 86_400_000) : 14);
    setSaid(state === 'guest' ? 'account.delete.done.guest' : 'account.delete.done');
    setNote(undefined);
    setMe(null);
    setTimeout(ask, 1500);
  };

  // nobody shown: there is no session, the account is closed, or the service did not answer
  const state = me === undefined ? line() : undefined;
  const none = state === 'signed-out' || state === 'off';
  const closed = state === 'closed';
  // a sign-in is added to the session: offered only when the screen says whose it is, or there is none
  const signable = Boolean(me) || none;
  useEffect(() => {
    if (!signable || !wanted) return;
    const failed = () => setSaid('account.why.failed');
    if (account.providers.includes('google')) account.google(google.current!, hear).catch(failed);
    if (account.providers.includes('telegram')) account.telegram(hear).then((open) => setTelegram(() => open), failed);
  }, [signable, wanted]);
  useEffect(ask, []);

  return (
    <Sheet title={t('account.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-account">
        {me === null && <p>{t('account.loading')}</p>}
        {me === undefined && <p>{t(none ? 'account.none' : closed ? 'net.closed.text' : 'account.away')}</p>}
        {me === undefined && !none && (
          <button type="button" className="uz-btn" onClick={ask}>
            {t('account.retry')}
          </button>
        )}
        {me && (
          <p>
            <b>{me.name}</b>
            <br />
            {t(me.state === 'guest' ? 'account.guest' : 'account.signed')}
          </p>
        )}
        <p role="status">{said ? t(said) : ''}</p>

        {me && (
          <SanctionList
            key={`sanctions ${me.code}`}
            lang={lang}
            account={account}
            // not `ask`: it takes the account off the screen, and what was being written with it
            lost={(reply) => {
              setSaid(why(reply));
              void account.me().then(setMe);
            }}
          />
        )}

        {me?.declared && <p>{t(me.age === 'adult' ? 'account.age.adult' : 'account.age.teen')}</p>}
        {me && !me.declared && !youngToday(read(YOUNG_KEY), Date.now()) && (
          <AgeQuestion
            lang={lang}
            off={busy}
            save={(born) => {
              setBusy(true);
              void account.declareAge(born).then((r) => {
                hear(r);
                // the day's hold at the adults-only door counts a date whose answer was lost, too. Only here: asking
                // who it is after a refused sign-in would forget the warning that sign-in just gave.
                if (!r.ok) void account.me().then(noteYoung);
              });
            }}
          />
        )}

        {signable && account.providers.length > 0 && (
          <section ref={ways} tabIndex={-1}>
            <h3>{t(me && me.state !== 'guest' ? 'account.link' : 'account.signin')}</h3>
            {me?.state === 'guest' && <p>{t('account.guest.note')}</p>}
            {wanted ? (
              <>
                <div ref={google} />
                {account.providers.includes('telegram') && (
                  <button type="button" className="uz-btn" disabled={!telegram || busy} onClick={telegram}>
                    {t('account.telegram')}
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="uz-btn"
                onClick={() => {
                  // the button goes away: the focus stays with what takes its place
                  ways.current!.focus();
                  setWanted(true);
                }}
              >
                {t('account.signin.show')}
              </button>
            )}
          </section>
        )}

        {(me || closed) &&
          (!me || me.state === 'guest' ? (
            <section>
              <p>{t('account.logout.guest')}</p>
              <Twice label={t('account.logout')} sure={t('account.logout.sure')} danger off={busy} act={signOut} />
            </section>
          ) : (
            <button type="button" className="uz-btn" disabled={busy} onClick={signOut}>
              {t('account.logout')}
            </button>
          ))}

        {me && (
          <details key={`data ${me.code}`}>
            <summary>{t('account.data')}</summary>
            <button type="button" className="uz-btn" disabled={busy} onClick={download}>
              {t('account.export')}
            </button>
            {/* under the first button: in sight on a phone */}
            <p role="status">{note ? t(note) : ''}</p>
            <p>{t(me.state === 'guest' ? 'account.delete.note.guest' : 'account.delete.note')}</p>
            <Twice
              label={t('account.delete')}
              sure={t('account.delete.sure')}
              danger
              off={busy}
              act={() => remove(me)}
            />
          </details>
        )}
      </div>
    </Sheet>
  );
}

export function openAccount(lang: Lang, account: Account, line: Props['line']): void {
  show((close) => <AccountWindow lang={lang} account={account} line={line} onClose={close} />);
}
