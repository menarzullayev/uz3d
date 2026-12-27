// The moderator's page: reports about players and appeals against sanctions. It is served beside the game, so the
// sign-in made there is the one used here.
import '../../web/src/ui/theme.css';
import './panel.css';
import { detectLang, HTML_LANG, type Key, type Params, translate } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { KEY } from '../../web/src/net/ticket.ts';
import { LANG_KEY, read } from '../../web/src/ui/settings.ts';
import {
  type Appeal,
  type Case,
  type CaseFile,
  client,
  type Decision,
  KINDS,
  type Kind,
  LENGTHS,
  storedSession,
  TIMED,
  type Trouble,
} from './api.ts';

const lang = detectLang(new URLSearchParams(location.search).get('lang'), read(LANG_KEY), navigator.languages);
const t = (key: Key, values?: Params) => translate(lang, key, values);
// Chrome writes Uzbek dates like English ones; Russian writes them as Uzbek does
const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru', { dateStyle: 'short', timeStyle: 'short' });
const when = (at: string) => date.format(new Date(at));
const length = (hours: number) => (hours < 24 ? t('panel.hours', { hours }) : t('panel.days', { days: hours / 24 }));
const call = client(import.meta.env.VITE_API_URL ?? '/api', storedSession);
// signed out, or another account, in the game's window: nothing shown or still on its way here is theirs to see
addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) location.reload();
});

/** A decision is asked twice. The focus starts on the way back, so that Enter pressed twice decides nothing. */
function Sure({ question, busy, yes, no }: { question: string; busy: boolean; yes(): void; no(): void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <fieldset className="panel-sure">
      <legend>{question}</legend>
      <button type="button" className="uz-btn uz-btn--danger" disabled={busy} onClick={yes}>
        {t('panel.confirm')}
      </button>
      <button type="button" className="uz-btn" ref={back} disabled={busy} onClick={no}>
        {t('panel.no')}
      </button>
    </fieldset>
  );
}

function Verdict({ name, busy, send }: { name: string; busy: boolean; send(d: Decision): void }) {
  const [kind, setKind] = useState<Kind>('warning');
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Decision>();
  const timed = TIMED.includes(kind);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!pending) opener.current?.focus();
  }, [pending]);
  const askFirst = (d: Decision) => {
    opener.current = document.activeElement as HTMLElement;
    setPending(d);
  };

  let sure: React.ReactNode;
  if (pending) {
    const s = pending.sanction;
    const what = s && [t(`sanction.kind.${s.kind}`), s.hours && length(s.hours)].filter(Boolean).join(', ');
    const question = what ? t('panel.sure.sanction', { name, what }) : t('panel.sure.dismiss', { name });
    sure = <Sure question={question} busy={busy} yes={() => send(pending)} no={() => setPending(undefined)} />;
  }
  return (
    <>
      {sure}
      <div className="panel-verdict" hidden={!!pending}>
        <button type="button" className="uz-btn" onClick={() => askFirst({})}>
          {t('panel.dismiss')}
        </button>
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            const why = reason.trim();
            if (why) askFirst({ sanction: { kind, reason: why, ...(timed && { hours }) } });
          }}
        >
          <h3>{t('panel.sanction')}</h3>
          <label className="uz-field">
            {t('panel.kind')}
            <select className="uz-input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`sanction.kind.${k}`)}
                </option>
              ))}
            </select>
          </label>
          {timed && (
            <label className="uz-field">
              {t('panel.length')}
              <select className="uz-input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {LENGTHS.map((h) => (
                  <option key={h} value={h}>
                    {length(h)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="uz-field">
            {t('panel.reason')}
            <textarea
              className="uz-input"
              rows={3}
              maxLength={1000}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button type="submit" className="uz-btn uz-btn--primary">
            {t('panel.next')}
          </button>
        </form>
      </div>
    </>
  );
}

function Dossier({ file, busy, send }: { file: CaseFile; busy: boolean; send(d: Decision): void }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <article>
      <h2 ref={head} tabIndex={-1}>
        {file.name} <small>{file.player}</small>
      </h2>
      <ul className="uz-list">
        {file.reports.map((r) => (
          <li key={`${r.reporter} ${r.at}`} className="panel-item">
            <p>
              <b>{t(`near.category.${r.category}`)}</b>, {t(`panel.subject.${r.subject}`)}
            </p>
            {r.body ? <blockquote>{r.body}</blockquote> : <p className="panel-meta">{t('panel.nobody')}</p>}
            <p className="panel-meta">{t('panel.from', { code: r.reporter, date: when(r.at) })}</p>
          </li>
        ))}
      </ul>
      <h3>{t('panel.earlier')}</h3>
      {!file.sanctions.length && <p className="panel-meta">{t('panel.earlier.none')}</p>}
      <ul className="uz-list">
        {file.sanctions.map((s) => (
          <li key={s.id} className="panel-item">
            <p>
              <b>{t(`sanction.kind.${s.kind}`)}</b>
              {s.reason.uz ? `: ${s.reason.uz}` : ''}
            </p>
            <p className="panel-meta">
              {when(s.from)}
              {s.until ? ` – ${when(s.until)}` : ''}
              {s.revokedAt ? `. ${t('panel.revoked')}` : ''}
            </p>
          </li>
        ))}
      </ul>
      <Verdict name={file.name} busy={busy} send={send} />
    </article>
  );
}

function AppealItem({ a, busy, send }: { a: Appeal; busy: boolean; send(state: 'upheld' | 'overturned'): void }) {
  const [pending, setPending] = useState<'upheld' | 'overturned'>();
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!pending) opener.current?.focus();
  }, [pending]);
  const askFirst = (state: 'upheld' | 'overturned') => {
    opener.current = document.activeElement as HTMLElement;
    setPending(state);
  };
  return (
    <li className="panel-item">
      <p>
        <b>{t(`sanction.kind.${a.kind}`)}</b>
        {a.reason.uz ? `: ${a.reason.uz}` : ''}
      </p>
      <blockquote>{a.body}</blockquote>
      <p className="panel-meta">{t('panel.from', { code: a.player, date: when(a.at) })}</p>
      {pending && (
        <Sure
          question={t(`panel.sure.${pending}`)}
          busy={busy}
          yes={() => send(pending)}
          no={() => setPending(undefined)}
        />
      )}
      <div className="panel-acts" hidden={!!pending}>
        <button type="button" className="uz-btn" onClick={() => askFirst('upheld')}>
          {t('panel.upheld')}
        </button>
        <button type="button" className="uz-btn" onClick={() => askFirst('overturned')}>
          {t('panel.overturned')}
        </button>
      </div>
    </li>
  );
}

function Panel() {
  const [tab, setTab] = useState<'cases' | 'appeals'>('cases');
  const [cases, setCases] = useState<Case[]>();
  const [appeals, setAppeals] = useState<Appeal[]>();
  const [open, setOpen] = useState<{ id: string; file: CaseFile }>();
  const [trouble, setTrouble] = useState<Trouble | 'unsure'>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const last = useRef<string | undefined>(undefined);
  // a case that answers after something else was chosen is not shown
  const opened = useRef(0);

  const fail = (why: Trouble) => {
    setTrouble(why);
    // whoever may not look is shown nothing that was loaded before
    if (why === 'signed-out' || why === 'not-moderator') {
      setCases(undefined);
      setAppeals(undefined);
      setOpen(undefined);
    }
  };
  /** The list of the open section, anew. Returns what went wrong. */
  const load = async (): Promise<Trouble | undefined> => {
    setTrouble(undefined);
    setSaved(false);
    if (tab === 'cases') {
      const a = await call<Case[]>('/mod/cases');
      if ('data' in a) return void setCases(a.data);
      fail(a.trouble);
      return a.trouble;
    }
    const a = await call<Appeal[]>('/mod/appeals');
    if ('data' in a) return void setAppeals(a.data);
    fail(a.trouble);
    return a.trouble;
  };
  // every look is written to the audit log, so nothing is fetched on a timer
  useEffect(() => {
    void load();
  }, [tab]);
  // after the drawing: an empty status line is not there to take the focus before
  useEffect(() => {
    if (saved || trouble) status.current?.focus();
  }, [saved, trouble]);
  // back from a case: the focus returns to where it came from
  useEffect(() => {
    if (!open && last.current) rows.current.get(last.current)?.focus();
  }, [open]);

  const look = async (id: string) => {
    const mine = ++opened.current;
    setTrouble(undefined);
    setSaved(false);
    const a = await call<CaseFile>(`/mod/cases/${id}`);
    if (mine !== opened.current) return;
    if (!('data' in a)) return fail(a.trouble);
    last.current = id;
    setOpen({ id, file: a.data });
  };
  const close = () => {
    opened.current++;
    setOpen(undefined);
  };
  const send = async (path: `/${string}`, body: object) => {
    opened.current++;
    setBusy(true);
    setTrouble(undefined);
    setSaved(false);
    const a = await call(path, body);
    const why = 'trouble' in a ? a.trouble : undefined;
    if (why && why !== 'gone' && why !== 'failed') {
      fail(why);
      return setBusy(false);
    }
    // decided here or elsewhere, or the answer was lost: the list says how it stands now
    const again = await load();
    // lost, and the list cannot be had either: the case stays, with what was typed
    if (why !== 'failed' || !again) {
      last.current = undefined;
      setOpen(undefined);
    }
    if (!why) setSaved(true);
    setTrouble(again ?? (why === 'failed' ? 'unsure' : why));
    setBusy(false);
  };

  const list = tab === 'cases' ? cases : appeals;
  // both when a saved decision is followed by a list that cannot be had
  const said = [saved && t('panel.saved'), trouble && t(`panel.${trouble}`)].filter(Boolean).join(' ');
  const note = said || (list ? '' : t('panel.loading'));
  return (
    <>
      <header className="panel-head">
        <h1>{t('panel.title')}</h1>
        <button type="button" className="uz-btn" disabled={busy} onClick={() => void load()}>
          {t('panel.refresh')}
        </button>
      </header>
      <div className="uz-ikat" />
      <main className="panel" data-open={open ? '' : undefined}>
        {trouble !== 'signed-out' && trouble !== 'not-moderator' && (
          <nav className="uz-seg panel-tabs" aria-label={t('panel.title')}>
            {(['cases', 'appeals'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                disabled={busy}
                onClick={() => {
                  setTab(k);
                  close();
                }}
              >
                {t(`panel.${k}`)}
              </button>
            ))}
          </nav>
        )}
        <p className="panel-status" role="status" ref={status} tabIndex={-1}>
          {note}
        </p>
        {trouble === 'signed-out' && (
          <a className="uz-btn uz-btn--primary" href="../">
            {t('panel.game')}
          </a>
        )}
        {tab === 'cases' && cases && (
          <div className="panel-cases">
            <div className="panel-queue">
              {!cases.length && <p>{t('panel.empty.cases')}</p>}
              <ul className="uz-list">
                {cases.map((c) => {
                  const late = Date.parse(c.due) < Date.now();
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="uz-row panel-row"
                        data-priority={c.priority}
                        disabled={busy}
                        aria-current={open?.id === c.id || undefined}
                        ref={(e) => {
                          if (e) rows.current.set(c.id, e);
                          else rows.current.delete(c.id);
                        }}
                        onClick={() => void look(c.id)}
                      >
                        <span>
                          <b>{c.name}</b> {c.player}
                          <small>
                            {t('panel.count', { n: Number(c.reports) })}
                            {c.priority === 1 ? `. ${t('panel.urgent')}` : ''}
                          </small>
                          <small data-late={late || undefined}>
                            {t(late ? 'panel.overdue' : 'panel.due', { date: when(c.due) })}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="panel-case">
              {open ? (
                <>
                  <button type="button" className="uz-btn panel-back" disabled={busy} onClick={close}>
                    {t('panel.back')}
                  </button>
                  <Dossier
                    key={open.id}
                    file={open.file}
                    busy={busy}
                    send={(d) => void send(`/mod/cases/${open.id}`, d)}
                  />
                </>
              ) : (
                cases.length > 0 && <p className="panel-meta">{t('panel.pick')}</p>
              )}
            </div>
          </div>
        )}
        {tab === 'appeals' && appeals && (
          <>
            {!appeals.length && <p>{t('panel.empty.appeals')}</p>}
            <ul className="uz-list">
              {appeals.map((a) => (
                <AppealItem
                  key={a.id}
                  a={a}
                  busy={busy}
                  send={(state) => void send(`/mod/appeals/${a.id}`, { state })}
                />
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

document.documentElement.lang = HTML_LANG[lang];
document.title = t('panel.title');
createRoot(document.getElementById('panel')!).render(<Panel />);
