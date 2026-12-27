// The phone: the job, the money, the friends and the ways to those nearby and to one's own penalties, in one window.
// The server decides everything; what a press brought is told where it always is, so the phone closes on a press.
import type { PlayCommand } from '@uz3d/core/rules/messages';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';
import { useSyncExternalStore } from 'react';
import type { PhoneStore } from './phone.ts';
import { Sheet, show } from './sheet.tsx';

const JOBS = ['taxi', 'delivery', 'bus', 'race'] as const;

interface PhoneProps {
  lang: Lang;
  store: PhoneStore;
  /** Where the player is, for how far a friend is. */
  at?: { x: number; z: number };
  send(cmd: PlayCommand): void;
  account?: () => void;
  near?: () => void;
  onClose(): void;
}

function PhoneWindow({ lang, store, at, send, account, near, onClose }: PhoneProps) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const { balance, level, moves, friends, ask, job } = useSyncExternalStore(store.listen, store.get);

  const button = (label: string, act: () => void, key?: string) => (
    <button
      key={key}
      type="button"
      className="uz-btn"
      onClick={(e) => {
        // closed first, at once: only one window is opened at a time, and the answer shows behind this one
        e.currentTarget.closest('dialog')!.close();
        act();
      }}
    >
      {label}
    </button>
  );

  return (
    <Sheet title={t('phone.title')} closeLabel={t('ui.close')} onClose={onClose}>
      <div className="uz-phone">
        <section>
          <h3>{t('phone.orders')}</h3>
          {job ? (
            <>
              <p>{t(`play.${job.kind}.${job.state as 'offered' | 'accepted' | 'picked_up'}`, { fare: job.fare })}</p>
              {job.state === 'offered' &&
                button(t('play.taxi.accept'), () => send({ type: 'job', kind: job.kind, do: 'accept' }))}
              {button(t('play.taxi.cancel'), () => send({ type: 'job', kind: job.kind, do: 'cancel' }))}
            </>
          ) : (
            <div className="uz-phone__jobs">
              {JOBS.map((kind) => button(t(`play.${kind}.ask`), () => send({ type: 'job', kind, do: 'ask' }), kind))}
            </div>
          )}
        </section>
        <section>
          <h3>{t('phone.money')}</h3>
          {balance !== undefined && (
            <p>
              <b>{t('play.money', { amount: balance })}</b> {t('play.level', { level: level ?? 1 })}
            </p>
          )}
          {moves.length ? (
            <ul className="uz-list">
              {moves.map((m) => (
                <li key={m.n}>
                  <span>{t(`phone.reason.${m.reason}`)}</span>
                  <span>
                    {m.delta > 0 ? '+' : ''}
                    {t('play.money', { amount: m.delta })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('phone.money.none')}</p>
          )}
        </section>
        <section>
          <h3>{t('phone.friends')}</h3>
          {friends.length ? (
            <ul className="uz-list">
              {friends.map((f) => (
                <li key={f.id}>
                  <span>
                    {t('play.social.away', { metres: Math.round(at ? Math.hypot(f.x - at.x, f.z - at.z) : 0) })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('phone.friends.none')}</p>
          )}
          {ask && button(t('play.social.befriend'), () => send({ type: 'social', do: 'friend' }))}
        </section>
        {(near || account) && (
          <section>
            <h3>{t('phone.people')}</h3>
            {near && button(t('near.title'), near)}
            {account && button(t('phone.reports'), account)}
          </section>
        )}
      </div>
    </Sheet>
  );
}

export function openPhone(props: Omit<PhoneProps, 'onClose'>): void {
  show((close) => <PhoneWindow {...props} onClose={close} />);
}
