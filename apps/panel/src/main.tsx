// The moderator's page: reports about players and appeals against sanctions. It is served beside the game, so the
// sign-in made there is the one used here.
import '../../web/src/ui/theme.css';
import './panel.css';
import { HTML_LANG } from '@uz3d/i18n';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { KEY } from '../../web/src/net/ticket.ts';
import {
  type Appeal,
  type Case,
  type CaseFile,
  client,
  type Decision,
  type Health,
  health,
  type Listed,
  type Machine,
  PER_PAGE,
  type Report,
  storedSession,
  type Trouble,
  whole,
} from './api.ts';
import { Players } from './players.tsx';
import { Server } from './server.tsx';
import { Lift, Past, Sure, useSure, Verdict } from './verdict.tsx';
import { lang, length, t, when } from './words.ts';

// lines of a chat stand seconds apart
const clock = new Intl.DateTimeFormat('ru', { timeStyle: 'medium' });
/** Guests share their names: a question says the code as well. */
const who = (name: string, code: string) => `${name} (${code})`;
const API = import.meta.env.VITE_API_URL ?? '/api';
const call = client(API, storedSession);
// signed out, or another account, in the game's window: nothing shown or still on its way here is theirs to see
addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) location.reload();
});
// nor when the browser brings the page back as it was, after whatever was done elsewhere
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

const keyOf = (r: Report) => `${r.reporter} ${r.at}`;

/** `fresh`: the reports that came in while the case was being read; they stand first. */
function Reports({ reports, fresh }: { reports: Report[]; fresh?: ReadonlySet<string> }) {
  const order = fresh
    ? [...reports].sort((a, b) => Number(fresh.has(keyOf(b))) - Number(fresh.has(keyOf(a))))
    : reports;
  return (
    <ul className="uz-list">
      {order.map((r) => (
        <li key={keyOf(r)} className="panel-item">
          <p>
            {fresh?.has(keyOf(r)) && <mark className="panel-new">{t('panel.new')}</mark>}{' '}
            <b>{t(`near.category.${r.category}`)}</b>, {t(`panel.subject.${r.subject}`)}
          </p>
          {r.body ? <blockquote>{r.body}</blockquote> : <p className="panel-meta">{t('panel.nobody')}</p>}
          {r.heard?.length ? (
            // not the reporter's words: apart from them, and said to be the server's
            <figure className="panel-heard">
              <figcaption>{t('panel.heard')}</figcaption>
              <ol>
                {r.heard.map((line) => (
                  <li key={`${line.at} ${line.text}`}>
                    <time dateTime={line.at}>{clock.format(new Date(line.at))}</time> {line.text}
                  </li>
                ))}
              </ol>
            </figure>
          ) : null}
          <p className="panel-meta">{t('panel.from', { code: r.reporter, date: when(r.at) })}</p>
        </li>
      ))}
    </ul>
  );
}

function Dossier({
  file,
  fresh,
  busy,
  decide,
  lift,
}: {
  file: CaseFile;
  fresh?: ReadonlySet<string>;
  busy: boolean;
  decide(d: Decision): void;
  lift(sanction: string, reason: string): void;
}) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <article>
      <h2 ref={head} tabIndex={-1}>
        {file.name} <small>{file.player}</small>
      </h2>
      <Reports reports={file.reports} fresh={fresh} />
      <h3>{t('panel.earlier')}</h3>
      {!file.sanctions.length && <p className="panel-meta">{t('panel.earlier.none')}</p>}
      <ul className="uz-list">
        {file.sanctions.map((s) => (
          <li key={s.id} className="panel-item">
            <Past s={s} />
            {!s.revokedAt && (!s.until || Date.parse(s.until) > Date.now()) && (
              <Lift
                name={who(file.name, file.player)}
                what={t(`sanction.kind.${s.kind}`)}
                busy={busy}
                send={(reason) => lift(s.id, reason)}
              />
            )}
          </li>
        ))}
      </ul>
      {file.state === 'open' && (
        <Verdict name={who(file.name, file.player)} latest={file.latest} busy={busy} send={decide} />
      )}
    </article>
  );
}

function AppealItem({ a, busy, send }: { a: Appeal; busy: boolean; send(state: 'upheld' | 'overturned'): void }) {
  const [pending, ask, back] = useSure<'upheld' | 'overturned'>();
  return (
    <li className="panel-item">
      <h2>
        {a.name} <small>{a.player}</small>
      </h2>
      <p>
        <b>{t(`sanction.kind.${a.kind}`)}</b>
        {a.reason.uz ? `: ${a.reason.uz}` : ''}
      </p>
      {a.reports.length > 0 && (
        <details>
          <summary>{t('panel.basis')}</summary>
          {a.total > a.reports.length && (
            <p className="panel-meta">{t('panel.basis.part', { shown: a.reports.length, total: a.total })}</p>
          )}
          <Reports reports={a.reports} />
        </details>
      )}
      <p>
        <b>{t('panel.appeal.says')}</b>
      </p>
      <blockquote>{a.body}</blockquote>
      <p className="panel-meta">{when(a.at)}</p>
      {a.own && <p>{t('panel.appeal.own')}</p>}
      {pending && (
        <Sure
          question={t(`panel.sure.${pending}`, { name: who(a.name, a.player) })}
          busy={busy}
          yes={() => send(pending)}
          no={back}
        />
      )}
      {!a.own && (
        <div className="panel-acts" hidden={!!pending}>
          <button type="button" className="uz-btn" onClick={() => ask('upheld')}>
            {t('panel.upheld')}
          </button>
          <button type="button" className="uz-btn" onClick={() => ask('overturned')}>
            {t('panel.overturned')}
          </button>
        </div>
      )}
    </li>
  );
}

// the city's name is written the same in every language and alphabet, so it is no translation
const title = `${t('app.name')}: ${t('panel.title').toLocaleLowerCase()}`;

function Panel() {
  // 'decided' holds what was decided, newest first: a mistake is taken back from there
  const [tab, setTab] = useState<'cases' | 'child' | 'decided' | 'appeals' | 'players' | 'server'>('cases');
  const [server, setServer] = useState<Health>();
  const [machine, setMachine] = useState<Machine>();
  const [page, setPage] = useState(0);
  const [queue, setQueue] = useState<Listed>();
  const cases = queue?.cases;
  // the service tells children's cases apart: an older one would answer that tab with every case
  const [kinds, setKinds] = useState(false);
  const [appeals, setAppeals] = useState<Appeal[]>();
  const [open, setOpen] = useState<{ id: string; file: CaseFile; fresh?: ReadonlySet<string> }>();
  const [trouble, setTrouble] = useState<Trouble | 'unsure'>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const last = useRef<string | undefined>(undefined);
  // a case or a list that answers after something else was chosen is not shown
  const opened = useRef(0);
  const listed = useRef(0);
  const turned = useRef(false);

  const waiting = tab === 'cases' || tab === 'child';
  const more = queue?.total === undefined ? cases?.length === PER_PAGE : (page + 1) * PER_PAGE < queue.total;
  /** How long it has waited, in whole hours, then whole days. */
  const age = (since: string) => {
    const hours = Math.floor((Date.now() - Date.parse(since)) / 3_600_000);
    return hours < 1 ? t('panel.age.under') : length(hours < 24 ? hours : Math.floor(hours / 24) * 24);
  };

  const fail = (why: Trouble) => {
    setTrouble(why);
    // whoever may not look is shown nothing that was loaded before
    if (why === 'signed-out' || why === 'stale' || why === 'not-moderator') {
      setQueue(undefined);
      setAppeals(undefined);
      setOpen(undefined);
    }
  };
  /** The list of the open section, anew. Returns what went wrong. */
  const load = async (): Promise<Trouble | undefined> => {
    setTrouble(undefined);
    setSaved(false);
    const mine = ++listed.current;
    // nothing to fetch until a player is asked for
    if (tab === 'players') return;
    if (tab === 'server') {
      // cleared first: a refresh that brought the same numbers must still be seen
      setServer(undefined);
      setMachine(undefined);
      const [h, m] = await Promise.all([health(API, '/health/game'), call<Machine>('/staff/server')]);
      if (mine !== listed.current) return;
      setServer(h);
      if ('data' in m) return void setMachine(m.data);
      // the machine's figures need a sign-in; whether the services answer does not
      if (m.trouble === 'signed-out' || m.trouble === 'stale' || m.trouble === 'not-moderator') fail(m.trouble);
      return;
    }
    if (tab === 'appeals') {
      const a = await call<Appeal[]>('/mod/appeals');
      if (mine !== listed.current) return;
      if ('data' in a) return void setAppeals(a.data);
      fail(a.trouble);
      return a.trouble;
    }
    const which = tab === 'decided' ? 'state=done&' : tab === 'child' ? 'kind=child_safety&' : '';
    let head: Headers | undefined;
    const a = await call<Case[]>(`/mod/cases?${which}page=${page}`, undefined, (h) => (head = h));
    if (mine !== listed.current) return;
    if ('data' in a) {
      const about = whole(head);
      if (about.total !== undefined) setKinds(true);
      return void setQueue({ cases: a.data, ...about });
    }
    fail(a.trouble);
    return a.trouble;
  };
  // every look is written to the audit log, so nothing is fetched on a timer
  useEffect(() => {
    void load();
  }, [tab, page]);
  // another page was asked for: the focus goes to its top
  useEffect(() => {
    if (!turned.current || !cases) return;
    turned.current = false;
    const row = cases[0] && rows.current.get(cases[0].id);
    // a page past the last one has no row: the way back is the pager
    (row ?? document.querySelector<HTMLElement>('.panel-queue .panel-acts button:not(:disabled)'))?.focus();
  }, [cases]);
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
  const turn = (to: number) => {
    turned.current = true;
    setPage(to);
    setQueue(undefined);
    close();
  };
  const send = async (path: `/${string}`, body: object) => {
    opened.current++;
    setBusy(true);
    setTrouble(undefined);
    setSaved(false);
    const a = await call(path, body);
    const why = 'trouble' in a ? a.trouble : undefined;
    // the case stays, with what came in since it was read put first; the decision is asked anew
    if (why === 'newer' && open) {
      const b = await call<CaseFile>(`/mod/cases/${open.id}`);
      if ('data' in b) {
        const read = new Set(open.file.reports.map(keyOf));
        const fresh = new Set(b.data.reports.map(keyOf).filter((k) => !read.has(k)));
        setOpen({ id: open.id, file: b.data, fresh });
        setTrouble(why);
      } else fail(b.trouble);
      return setBusy(false);
    }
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

  const list = tab === 'appeals' ? appeals : tab === 'server' ? server : tab === 'players' || cases;
  const locked = trouble === 'signed-out' || trouble === 'stale' || trouble === 'not-moderator';
  // both when a saved decision is followed by a list that cannot be had
  const said = [saved && t('panel.saved'), trouble && t(`panel.${trouble}`)].filter(Boolean).join(' ');
  // said in the status line, so that a screen reader hears how it went
  const checked =
    tab === 'server' &&
    server &&
    (server.away
      ? t('panel.server.away')
      : `${t('panel.server.checked', { time: when(server.at) })} ${t(server.accounts && server.game ? 'panel.server.fine' : 'panel.server.trouble')}`);
  const note = said || checked || (list ? '' : t('panel.loading'));
  return (
    <>
      <header className="panel-head">
        <h1>{title}</h1>
        {/* refused on the players tab, it is the way back once the right is there again */}
        {(tab !== 'players' || locked) && (
          <button type="button" className="uz-btn" disabled={busy} onClick={() => void load()}>
            {t('panel.refresh')}
          </button>
        )}
      </header>
      <div className="uz-ikat" />
      <main className="panel" data-open={open ? '' : undefined}>
        {!locked && (
          <nav className="uz-seg panel-tabs" aria-label={t('panel.title')}>
            {(
              ['cases', ...(kinds ? (['child'] as const) : []), 'decided', 'appeals', 'players', 'server'] as const
            ).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                disabled={busy}
                onClick={() => {
                  turned.current = false;
                  close();
                  // the same list is not asked for again, so it must not be cleared
                  if (k === tab && !page) return;
                  setTab(k);
                  setPage(0);
                  setQueue(undefined);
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
        {(trouble === 'signed-out' || trouble === 'stale') && (
          <a className="uz-btn uz-btn--primary" href="../">
            {t('panel.game')}
          </a>
        )}
        {tab !== 'appeals' && cases && (
          <div className="panel-cases">
            <div className="panel-queue">
              {queue?.total !== undefined && (
                <p className="panel-meta">
                  {t('panel.total', { n: queue.total })}
                  {waiting && queue.oldest && (
                    <strong>
                      {' '}
                      {t('panel.oldest', {
                        category: t(`near.category.${queue.oldest.category}`),
                        age: age(queue.oldest.since),
                      })}
                    </strong>
                  )}
                </p>
              )}
              {!cases.length && (
                <p>
                  {t(
                    page
                      ? 'panel.empty.page'
                      : `panel.empty.${tab === 'child' ? 'child' : waiting ? 'cases' : 'decided'}`,
                  )}
                </p>
              )}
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
                          {c.at ? (
                            <small>{t('panel.at', { date: when(c.at) })}</small>
                          ) : (
                            <small data-late={late || undefined}>
                              {t(late ? 'panel.overdue' : 'panel.due', { date: when(c.due) })}
                            </small>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {(page > 0 || more) && (
                <div className="panel-acts">
                  <button type="button" className="uz-btn" disabled={busy || !page} onClick={() => turn(page - 1)}>
                    {t(waiting ? 'panel.page.prev' : 'panel.page.newer')}
                  </button>
                  <button type="button" className="uz-btn" disabled={busy || !more} onClick={() => turn(page + 1)}>
                    {t(waiting ? 'panel.page.next' : 'panel.page.older')}
                  </button>
                </div>
              )}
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
                    fresh={open.fresh}
                    busy={busy}
                    decide={(d) => void send(`/mod/cases/${open.id}`, { seen: open.file.latest, ...d })}
                    lift={(id, reason) => void send(`/mod/sanctions/${id}/lift`, { reason })}
                  />
                </>
              ) : (
                cases.length > 0 && <p className="panel-meta">{t('panel.pick')}</p>
              )}
            </div>
          </div>
        )}
        {tab === 'players' && !locked && <Players call={call} lost={fail} />}
        {tab === 'server' && server && !server.away && <Server health={server} machine={machine} />}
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
document.title = title;
createRoot(document.getElementById('panel')!).render(<Panel />);
