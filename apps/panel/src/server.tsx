// Is the game up, and how is it doing: for whoever is on duty.
import { TICK } from '../../../packages/core/src/protocol.ts';
import type { Health } from './api.ts';
import { t } from './words.ts';

/** The time one step of the world has before the next is due, ms. */
const BUDGET = Math.round(1000 / TICK);

export function Server({ health: { accounts, game } }: { health: Health }) {
  const state = (up: boolean) => (
    <dd data-down={!up || undefined}>{t(up ? 'panel.server.up' : 'panel.server.down')}</dd>
  );
  return (
    <dl className="panel-server">
      <dt>{t('panel.server.accounts')}</dt>
      {state(accounts)}
      <dt>{t('panel.server.game')}</dt>
      {state(!!game)}
      {game && (
        <>
          <dt>{t('panel.server.players')}</dt>
          <dd>{game.players}</dd>
          <dt>{t('panel.server.lines')}</dt>
          <dd>{game.lines}</dd>
          <dt>{t('panel.server.tick')}</dt>
          <dd data-down={game.tickMs > BUDGET || undefined}>
            {t('panel.server.ms', { ms: game.tickMs, budget: BUDGET })}
            {game.tickMs > BUDGET && ` — ${t('panel.server.slow')}`}
          </dd>
          <dt>{t('panel.server.failures')}</dt>
          <dd data-down={game.failures > 0 || undefined}>{game.failures}</dd>
        </>
      )}
    </dl>
  );
}
