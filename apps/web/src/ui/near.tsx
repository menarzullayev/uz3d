// The players around: report one or block them, and take a block back. Loaded only when somebody opens it.
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import type { Account } from '../net/account.ts';
import { type Reply, why } from './my-data.ts';
import { CATEGORIES, called, type Neighbour } from './near.ts';
import { Sheet, show } from './sheet.tsx';

interface Blocked {
  code: string;
  name: string;
  /** A guest has no name of their own: the list tells them apart by the day and hour of the block. */
  guest?: boolean;
  since?: string;
}
interface Props {
  lang: Lang;
  account: Account;
  /** As they were when the window was opened: a list that moves under the finger is pressed wrongly. */
  list: readonly Neighbour[];
  /** Opened from a chat line: what is reported is what was written. */
  chat: boolean;
  onClose(): void;
}

function Near({ lang, account, list, chat, onClose }: Props) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const named = (p: Neighbour) => called(p.name, p.code, t('chat.guest'));
  const [ready, setReady] = useState(false);
  // not `disabled`: a button that is disabled while it has the focus throws it out of the window
  const sending = useRef(false);
  const status = useRef<HTMLParagraphElement>(null);
  const [note, setNote] = useState<Key>();
  // by code, which stays when a player comes back with a new id
  const [about, setAbout] = useState<string>();
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  // Chrome writes Uzbek dates like English ones; Russian writes them as Uzbek does
  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru', { dateStyle: 'short', timeStyle: 'short' });
  const titled = (b: Blocked) =>
    b.name && !b.guest ? b.name : t('near.blocked.guest', { date: date.format(new Date(b.since ?? Date.now())) });

  const fail = (reply: Reply) => {
    // the list may have changed by nothing: a refusal of its own says why
    const code = typeof reply === 'string' ? 0 : reply.status;
    setNote(code === 404 ? 'near.gone' : code === 409 ? 'near.blocks.full' : why(reply));
    // another window changed the account: ask who it is, and the next press counts
    if (reply === 'switched') void start();
  };
  const blocks = async () => {
    const reply = await account.request('GET', '/blocks');
    if (typeof reply !== 'string' && reply.status === 200) setBlocked(reply.data as Blocked[]);
    else fail(reply);
  };
  const start = async () => {
    // the service answers only for the account that `me` last gave
    const me = await account.me();
    setReady(Boolean(me));
    if (!me) return setNote('account.away');
    await blocks();
  };
  useEffect(() => {
    void start();
  }, []);

  // one request at a time; its answer takes the focus, so that it is seen and read out
  const send = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    await work();
    sending.current = false;
    status.current?.focus();
  };

  const block = (who: Blocked, on: boolean) =>
    send(async () => {
      const reply = await account.request(on ? 'POST' : 'DELETE', `/blocks/${encodeURIComponent(who.code)}`);
      if (typeof reply === 'string' || reply.status !== 204) return fail(reply);
      setNote(on ? 'near.blocked' : 'near.unblocked');
      // changed here and not asked again: a list that then fails to load must not say the block failed
      const now = new Date().toISOString();
      setBlocked((old) => [...(on ? [{ since: now, ...who }] : []), ...old.filter((b) => b.code !== who.code)]);
      // then the server's own entry, quietly: only it says who is a guest and is listed by the time, not the name
      const list = on && (await account.request('GET', '/blocks'));
      if (list && typeof list !== 'string' && list.status === 200) setBlocked(list.data as Blocked[]);
    });
  const report = (player: string, form: FormData) =>
    send(async () => {
      const category = String(form.get('category'));
      const body = String(form.get('body')).trim();
      const reply = await account.request('POST', '/reports', {
        player,
        // the words are for the server to add (`srv`): a reporter who sent them could make them up
        subject: chat ? 'message' : category === 'cheating' ? 'cheating' : 'behaviour',
        category,
        ...(body && { body }),
      });
      if (typeof reply === 'string') return fail(reply);
      if (reply.status === 201) {
        setNote('near.reported');
        setAbout(undefined);
      } else if (reply.status === 429) setNote('near.report.many');
      else if ((reply.data as { message?: string } | undefined)?.message === 'suspended') setNote('near.report.barred');
      else fail(reply);
    });
  const where = (p: Neighbour) => {
    if (p.ago !== undefined) return p.ago ? t('near.ago', { minutes: p.ago }) : t('near.ago.now');
    const metres = t('near.metres', { metres: p.metres });
    return [t(p.onFoot ? 'near.foot' : 'near.car'), t(`near.side.${p.side}`), metres].join(', ');
  };

  return (
    <Sheet title={t('near.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-near">
        <p role="status" ref={status} tabIndex={-1}>
          {note ? t(note) : ''}
        </p>
        {!list.length && <p>{t('near.empty')}</p>}
        <ul>
          {list.map((p) => (
            <li key={p.code ?? p.id}>
              <p>
                {p.paint !== undefined && (
                  <span
                    className="uz-near__paint"
                    aria-hidden="true"
                    style={{ background: `#${p.paint.toString(16).padStart(6, '0')}` }}
                  />
                )}
                <b>{named(p)}</b> {where(p)}
              </p>
              {!p.code && <p>{t('near.guest')}</p>}
              {p.code && (
                <>
                  <button
                    type="button"
                    className="uz-btn"
                    aria-expanded={about === p.code}
                    aria-label={`${t('near.report')}: ${named(p)}, ${where(p)}`}
                    disabled={!ready}
                    onClick={() => setAbout(about === p.code ? undefined : p.code)}
                  >
                    {t('near.report')}
                  </button>
                  <button
                    type="button"
                    className="uz-btn"
                    aria-label={`${t('near.block')}: ${named(p)}, ${where(p)}`}
                    disabled={!ready || blocked.some((b) => b.code === p.code)}
                    onClick={() => block({ code: p.code!, name: named(p) }, true)}
                  >
                    {t('near.block')}
                  </button>
                </>
              )}
              {p.code && about === p.code && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void report(p.code!, new FormData(e.currentTarget));
                  }}
                >
                  <label className="uz-field">
                    {t('near.what')}
                    <select className="uz-input" name="category" required defaultValue="">
                      <option value="" disabled>
                        …
                      </option>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(`near.category.${c}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="uz-field">
                    {t('near.more')}
                    <textarea className="uz-input" name="body" rows={3} maxLength={1000} />
                  </label>
                  <button type="submit" className="uz-btn uz-btn--primary">
                    {t('near.send')}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {blocked.length > 0 && (
          <section>
            <h3>{t('near.blocked.title')}</h3>
            <ul>
              {blocked.map((b) => (
                <li key={b.code}>
                  <p>
                    <b>{titled(b)}</b>
                  </p>
                  <button
                    type="button"
                    className="uz-btn"
                    aria-label={`${t('near.unblock')}: ${titled(b)}`}
                    onClick={() => block(b, false)}
                  >
                    {t('near.unblock')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Sheet>
  );
}

export function openNear(lang: Lang, account: Account, list: readonly Neighbour[], chat = false): void {
  show((close) => <Near lang={lang} account={account} list={list} chat={chat} onClose={close} />);
}
