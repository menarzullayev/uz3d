// The day's three tasks, folded into the card of the job (`src/play` draws the card). The server counts and pays; here
// they are only shown, and a task paid while one watches is said aloud.

import { DAILY_PRIZE } from '@uz3d/core/rules/daily';
import type { PlayEvent } from '@uz3d/core/rules/messages';
import { type Key, type Lang, type Params, translate } from '@uz3d/i18n';

type Daily = Extract<PlayEvent, { type: 'daily' }>;

export function dailyText(lang: Lang, news: Daily, before?: Daily) {
  const t = (key: Key, values?: Params) => translate(lang, key, values);
  const sum = (slot: number) => `+${t('play.money', { amount: DAILY_PRIZE[slot]! })}`;
  const rows = news.tasks.map((task, slot) => {
    const mine = task.mine === undefined ? '' : ` · ${t('daily.mine', { n: task.mine })}`;
    const end = task.paid ? `✓ ${t('daily.paid')}` : sum(slot);
    return `${t(`daily.task.${task.code}`, { of: task.of })} — ${task.done}/${task.of}${mine} · ${end}`;
  });
  // only what turned paid under the player's eyes: not what was paid before they looked
  const paid = news.tasks.flatMap((task, slot) =>
    task.paid && before?.day === news.day && !before.tasks[slot]!.paid ? [t('daily.done', { sum: sum(slot) })] : [],
  );
  const title = t('daily.title', { done: news.tasks.filter((x) => x.done >= x.of).length, of: news.tasks.length });
  return { title, rows, said: paid.join(' ') };
}

export function createDaily(lang: Lang): (events: readonly PlayEvent[]) => void {
  const box = document.createElement('div');
  box.id = 'daily';
  box.className = 'later'; // hidden with the rest while a newcomer is still being shown one thing at a time
  const fold = box.appendChild(document.createElement('details'));
  const title = fold.appendChild(document.createElement('summary'));
  const list = fold.appendChild(document.createElement('ul'));
  const said = box.appendChild(document.createElement('p'));
  said.setAttribute('role', 'status');
  let before: Daily | undefined;
  return (events) => {
    for (const e of events) {
      if (e.type !== 'daily') continue;
      const card = document.getElementById('play');
      if (card && box.parentElement !== card) card.insertBefore(box, card.querySelector('.toast'));
      const shown = dailyText(lang, e, before);
      before = e;
      title.textContent = shown.title;
      list.replaceChildren(
        ...shown.rows.map((row) => Object.assign(document.createElement('li'), { textContent: row })),
      );
      if (shown.said) said.textContent = shown.said;
    }
  };
}
