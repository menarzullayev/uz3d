// The player's sanctions in the account window: what, why, until when, and the appeal where one may be made.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useState } from 'react';
import type { Account } from '../net/account.ts';
import { type Reply, why } from './my-data.ts';
import { current, type Sanction } from './sanctions.ts';

interface Props {
  lang: Lang;
  account: Account;
  /** The window's account is no longer this one, or is signed in no more: it asks who is there and says why. */
  lost(reply: Reply): void;
}

export function SanctionList({ lang, account, lost }: Props) {
  const t = (key: Key, values?: Record<string, string>) => translate(lang, key, values);
  const [list, setList] = useState<Sanction[]>([]);
  const [note, setNote] = useState<Key>();
  const [busy, setBusy] = useState(false);
  // Chrome writes Uzbek dates like English ones; Russian writes them as Uzbek does
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru', { dateStyle: 'short', timeStyle: 'short' });

  const fail = (reply: Reply) => {
    if (reply === 'switched' || (typeof reply !== 'string' && reply.status === 401)) lost(reply);
    else setNote(why(reply));
  };
  const load = async () => {
    const reply = await account.request('GET', '/me/sanctions');
    if (typeof reply !== 'string' && reply.status === 200) setList(current(reply.data as Sanction[], Date.now()));
    else fail(reply);
  };
  useEffect(() => {
    void load();
  }, []);

  const appeal = async (id: string, body: string) => {
    setBusy(true);
    const reply = await account.request('POST', `/me/sanctions/${encodeURIComponent(id)}/appeal`, { body });
    // 409: it has been appealed, from another device for one, and the list says how that stands
    if (typeof reply !== 'string' && reply.status === 409) await load();
    else if (typeof reply !== 'string' && reply.status === 201) {
      // marked here: a list that then fails to load must not say the appeal failed
      setList((all) => all.map((s) => (s.id === id ? { ...s, appeal: 'pending', mayAppeal: false } : s)));
      setNote('sanction.appeal.sent');
    } else fail(reply);
    setBusy(false);
  };

  if (!list.length && !note) return null;
  return (
    <section className="uz-sanctions">
      <h3>{t('sanction.title')}</h3>
      <ul>
        {list.map((s) => (
          <li key={s.id}>
            <p>
              <b>{t(`sanction.kind.${s.kind}`)}</b>
              {s.reason?.uz ? `: ${s.reason.uz}` : ''}
            </p>
            {s.kind === 'permanent_ban' && <p>{t('sanction.forever')}</p>}
            {s.until && <p>{t('sanction.until', { date: date.format(new Date(s.until)) })}</p>}
            {s.appeal && <p>{t(`sanction.appeal.${s.appeal}`)}</p>}
            {(s.mayAppeal ?? !s.appeal) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const body = String(new FormData(e.currentTarget).get('body')).trim();
                  if (body) void appeal(s.id, body);
                }}
              >
                <label className="uz-field">
                  {t('sanction.appeal.label')}
                  <textarea className="uz-input" name="body" rows={3} maxLength={2000} required />
                </label>
                <button type="submit" className="uz-btn" disabled={busy}>
                  {t('sanction.appeal.send')}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <p role="status">{note ? t(note) : ''}</p>
    </section>
  );
}
