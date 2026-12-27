// Is the game up, and how is it doing: for whoever is on duty.
import { TICK } from '../../../packages/core/src/protocol.ts';
import type { Health, Machine } from './api.ts';
import { num, size, t } from './words.ts';

/** The time one step of the world has before the next is due, ms. */
const BUDGET = Math.round(1000 / TICK);

export function Server({ health: { accounts, game }, machine }: { health: Health; machine?: Machine }) {
  /** Under a tenth free is said in words as well as in colour. */
  const room = ({ free, total }: Machine['memory']) => {
    const low = free < total / 10;
    return (
      <dd data-down={low || undefined}>
        {t('panel.server.free', { free: size(free), total: size(total) })}
        {low && ` — ${t('panel.server.low')}`}
      </dd>
    );
  };
  // more waiting for the processor than it has cores
  const busy = machine && machine.load[0] > machine.cores;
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
      {machine && (
        <>
          <dt>{t('panel.server.load')}</dt>
          <dd data-down={busy || undefined}>
            {t('panel.server.load.of', { load: num(machine.load[0]), cores: machine.cores })}
            {busy && ` — ${t('panel.server.busy')}`}
          </dd>
          <dt>{t('panel.server.memory')}</dt>
          {room(machine.memory)}
          <dt>{t('panel.server.disk')}</dt>
          {room(machine.disk)}
          <dt>{t('panel.server.database')}</dt>
          <dd>{size(machine.database)}</dd>
        </>
      )}
    </dl>
  );
}
