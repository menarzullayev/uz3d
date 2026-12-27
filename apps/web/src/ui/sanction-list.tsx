// The player's sanctions in the account window: what, why, until when, and one appeal for each.
import { type Key, type Lang, translate } from '@uz3d/i18n';
import { useEffect, useState } from 'react';
import type { Account } from '../net/account.ts';
import { why } from './my-data.ts';
import { current, type Sanction } from './sanctions.ts';

export function SanctionList({ lang, account }: { lang: Lang; account: Account }) {
  const t = (key: Key, values?: Record<string, string>) => translate(lang, key, values);
  const [list, setList] = useState<Sanction[]>([]);
  const [note, setNote] = useState<Key>();
  const [busy, setBusy] = useState(false);
  // Chrome writes Uzbek dates like English ones; Russian writes them as Uzbek does
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru', { dateStyle: 'short', timeStyle: 'short' });

  const load = async () => {
    const reply = await account.request('GET', '/me/sanctions');
    if (typeof reply !== 'string' && reply.status === 200) setList(current(reply.data as Sanction[], Date.now()));
    else setNote(why(reply));
  };
  useEffect(() => {
    void load();
  }, []);

  const appeal = async (id: string, body: string) => {
    setBusy(true);
    const reply = await account.request('POST', `/me/sanctions/${encodeURIComponent(id)}/appeal`, { body });
    // 409: it has been appealed, from another device for one
    if (typeof reply !== 'string' && (reply.status === 201 || reply.status === 409)) {
      setNote('sanction.appeal.sent');
      await load();
    } else setNote(why(reply));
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
            {s.appeal ? (
              <p>{t(`sanction.appeal.${s.appeal}`)}</p>
            ) : (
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
