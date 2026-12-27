// Friends: a button to ask whoever stands beside, buttons to give money to a friend beside, and the friends online
// with how far they are. The server decides all of it.
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import type { Ctx } from '../engine/feature.ts';

type Friends = Extract<PlayEvent, { type: 'friends' }>;
const GIFTS = [1000, 10_000];

export function createFriendsCard(
  ctx: Ctx,
  panel: HTMLElement,
  t: (key: string, values?: Record<string, string | number>) => string,
  send: (cmd: PlayCommand) => void,
  say: (message: string) => void,
) {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element) =>
    parent.appendChild(document.createElement(tag));
  const button = (parent: Element, act: () => void) => {
    const b = add('button', parent);
    b.type = 'button';
    b.onclick = () => {
      b.blur(); // otherwise the space bar presses it again instead of braking
      act();
    };
    return b;
  };
  const card = add('div', panel);
  const asking = button(card, () => send({ type: 'social', do: 'friend' }));
  const giving = GIFTS.map((amount) => ({
    amount,
    button: button(card, () => send({ type: 'social', do: 'gift', amount })),
  }));
  const list = add('div', card);
  let state: Friends | undefined;
  let rows: { x: number; z: number; text: HTMLElement }[] = [];

  const distances = () => {
    const player = ctx.find('player');
    for (const row of rows) {
      const metres = player ? Math.round(Math.hypot(row.x - player.position.x, row.z - player.position.z)) : 0;
      const text = t('play.social.away', { metres });
      if (row.text.textContent !== text) row.text.textContent = text;
    }
  };
  const draw = () => {
    asking.hidden = state?.near !== 'other';
    asking.textContent = t('play.social.befriend');
    for (const g of giving) {
      g.button.hidden = state?.near !== 'friend';
      g.button.textContent = t('play.social.give', { amount: g.amount });
    }
    list.textContent = '';
    rows = (state?.list ?? []).map(({ id, x, z }) => {
      const row = add('p', list);
      const text = add('span', row);
      const remove = button(row, () => send({ type: 'social', do: 'unfriend', id }));
      remove.textContent = t('play.social.remove');
      return { x, z, text };
    });
    distances();
  };
  draw();

  return {
    hear(e: PlayEvent) {
      if (e.type === 'me') state = undefined;
      else if (e.type === 'friends') state = e;
      else if (e.type === 'friend') return say(t(`play.social.${e.state}`));
      else return;
      draw();
    },
    tick: distances,
  };
}
