// Friends: a button to ask whoever stands beside, and the friends online with how far they are; a friend beside
// may be given money. The server decides all of it.
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import { SOCIAL } from '@uz3d/core/rules/social';
import type { Ctx } from '../engine/feature.ts';
import { createSure } from './ask.ts';

type Friends = Extract<PlayEvent, { type: 'friends' }>;
const GIFTS = [1000, 10_000];

export function createFriendsCard(
  ctx: Ctx,
  panel: HTMLElement,
  more: HTMLElement,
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
  const list = add('div', more);
  let state: Friends | undefined;
  let level = 1;
  const sure = createSure();
  /** By friend: kept while they stay, so that a button is not replaced under the finger. */
  const rows = new Map<number, ReturnType<typeof row>>();

  const row = (id: number) => {
    const line = add('p', list);
    const text = add('span', line);
    const giving = GIFTS.map((amount) => {
      const b = button(line, () => send({ type: 'social', do: 'gift', id, amount }));
      b.textContent = t('play.social.give', { amount });
      return b;
    });
    const going = button(line, () => send({ type: 'way', friend: id }));
    going.dataset.folds = '';
    const removing = button(line, () => {
      if (sure.press(id, performance.now())) send({ type: 'social', do: 'unfriend', id });
      distances();
    });
    return { line, text, giving, going, removing, x: 0, z: 0 };
  };
  const distances = () => {
    const player = ctx.find('player');
    const young = level < SOCIAL.giftLevel;
    for (const [id, r] of rows) {
      const metres = player ? Math.hypot(r.x - player.position.x, r.z - player.position.z) : 0;
      const away = t('play.social.away', { metres: Math.round(metres) });
      // a button that would only be refused is not offered; why is said instead
      const text = young && metres <= SOCIAL.near ? `${away} ${t('play.refused.level')}` : away;
      if (r.text.textContent !== text) r.text.textContent = text;
      for (const b of r.giving) b.hidden = young || metres > SOCIAL.near;
      const show = t('play.way.show');
      if (r.going.textContent !== show) r.going.textContent = show;
      const remove = t(sure.armed(id, performance.now()) ? 'play.sure' : 'play.social.remove');
      if (r.removing.textContent !== remove) r.removing.textContent = remove;
    }
  };
  const draw = () => {
    asking.hidden = !state?.ask;
    asking.textContent = t('play.social.befriend');
    const online = new Set(state?.list.map((f) => f.id));
    for (const [id, r] of rows) {
      if (online.has(id)) continue;
      r.line.remove();
      rows.delete(id);
    }
    for (const { id, x, z } of state?.list ?? []) {
      let r = rows.get(id);
      if (!r) {
        r = row(id);
        rows.set(id, r);
      }
      Object.assign(r, { x, z });
    }
    distances();
  };
  draw();

  return {
    hear(e: PlayEvent) {
      if (e.type === 'me' || e.type === 'level') level = e.level;
      if (e.type === 'me') state = undefined;
      else if (e.type === 'friends') state = e;
      else if (e.type === 'friend') return say(t(`play.social.${e.state}`));
      else return;
      draw();
    },
    tick: distances,
  };
}
