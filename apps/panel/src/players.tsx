// One player's card, by the code or the exact name. A guest is found by code only: names and the `#…` labels of
// the reports do not lead to one. Every card shown is written to the audit log.
import { useState } from 'react';
import { type Card, type Client, find, type Trouble } from './api.ts';
import { Past } from './verdict.tsx';
import { t } from './words.ts';

interface Found {
  players: Card[];
  more: boolean;
}

/** `lost`: what only signing in again answers, so the page takes it from there. */
export function Players({ call, lost }: { call: Client; lost(why: Trouble): void }) {
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<Found>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const look = async () => {
    const path = find(typed);
    if (!path || busy) return;
    // not sent: it finds nobody, and a miss counts against the limit
    if (typed.trim().startsWith('#')) {
      setFound(undefined);
      return setNote(t('panel.players.label'));
    }
    setBusy(true);
    setFound(undefined);
    setNote(t('panel.loading'));
    const a = await call<Found>(path);
    setBusy(false);
    if ('data' in a) {
      setFound(a.data);
      const n = a.data.players.length;
      return setNote(n ? t('panel.players.found', { n }) : t('panel.players.none'));
    }
    const why = a.trouble;
    if (why === 'signed-out' || why === 'stale' || why === 'not-moderator') return lost(why);
    // `gone` is a code nobody has, `own-case` one's own card
    if (why === 'gone') return setNote(t('panel.players.none'));
    setNote(t(why === 'own-case' ? 'panel.players.own' : `panel.${why}`));
  };

  return (
    <section className="panel-players">
      <form
        className="panel-form"
        onSubmit={(e) => {
          e.preventDefault();
          void look();
        }}
      >
        <label className="uz-field">
          <span>{t('panel.players.ask')}</span>
          <input
            className="uz-input"
            type="search"
            value={typed}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        <p className="panel-meta">{t('panel.players.guests')}</p>
        <button type="submit" className="uz-btn uz-btn--primary" disabled={busy || !typed.trim()}>
          {t('panel.players.find')}
        </button>
      </form>
      <p className="panel-status" role="status">
        {note}
      </p>
      {found && (
        <ul className="uz-list">
          {found.players.map((p, i) => (
            <li key={i} className="panel-item">
              <h2>
                {p.name} {p.code && <small>{p.code}</small>}
              </h2>
              <p>
                {t(`panel.players.state.${p.state}`)}. {t('panel.players.reports', { n: p.reports })}
              </p>
              <h3>{t('panel.earlier')}</h3>
              {!p.sanctions.length && <p className="panel-meta">{t('panel.earlier.none')}</p>}
              <ul className="uz-list">
                {p.sanctions.map((s) => (
                  <li key={s.id} className="panel-item">
                    <Past s={s} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {found?.more && <p className="panel-meta">{t('panel.players.more')}</p>}
    </section>
  );
}
