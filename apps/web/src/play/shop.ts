// The shop: colours for sale and the box, with the chance of each colour and the limits in the open. The server decides
// all of it. Colours owned are offered to the vehicles as `wardrobe`.
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import type { Ctx } from '../engine/feature.ts';

declare module '../engine/feature.ts' {
  interface Services {
    /** Bought or won car colours, as 0xRRGGBB; it grows as they come. */
    wardrobe: { paints: number[] };
  }
}

type Shelf = Extract<PlayEvent, { type: 'shop' }>;

export function createShopCard(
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
  const wardrobe = { paints: [] as number[] };
  ctx.provide('wardrobe', wardrobe);

  let open = false;
  let shelf: Shelf | undefined;
  const toggle = () => {
    open = !open;
    if (open) send({ type: 'shop', do: 'look' });
    draw();
  };
  const card = add('div', panel);
  const opening = button(more, toggle);
  opening.dataset.folds = ''; // what it unfolds is further down the panel
  const inside = add('div', card);

  /** A colour's name; one sold no more has none, and is said so with its code. */
  const paint = (code: string) => {
    const key = `play.paint.${code}`;
    const name = t(key);
    return name === key ? t('play.box.retired', { paint: code }) : name;
  };
  const draw = () => {
    opening.textContent = t('play.shop.open');
    opening.setAttribute('aria-expanded', String(open));
    inside.textContent = '';
    if (!open || !shelf) return;
    for (const p of shelf.paints) {
      const line = add('p', inside);
      const swatch = add('span', line);
      swatch.textContent = '■ ';
      swatch.style.color = `#${p.color.toString(16).padStart(6, '0')}`;
      swatch.setAttribute('aria-hidden', 'true');
      add('span', line).textContent = `${paint(p.code)} `;
      const b = button(line, () => send({ type: 'shop', do: 'buy', code: p.code }));
      b.textContent = p.owned ? t('play.shop.owned') : t('play.shop.price', { price: p.price });
      b.disabled = p.owned;
    }
    // Said here so that a racer knows what a gold medal is for.
    for (const p of shelf.prizes) {
      const line = add('p', inside);
      const swatch = add('span', line);
      swatch.textContent = '■ ';
      swatch.style.color = `#${p.color.toString(16).padStart(6, '0')}`;
      swatch.setAttribute('aria-hidden', 'true');
      add('span', line).textContent = `${paint(p.code)}: ${t(p.owned ? 'play.shop.owned' : 'play.prize.how')}`;
    }
    const { box } = shelf;
    const odds = box.odds.map(([code, percent]) => `${paint(code)} ${percent}%`).join(', ');
    add('p', inside).textContent = t('play.box.odds', { odds });
    add('p', inside).textContent = t('play.box.once', { count: shelf.paints.length });
    add('p', inside).textContent = t('play.box.limits', {
      day: box.spentDay,
      perDay: box.perDay,
      month: box.spentMonth,
      perMonth: box.perMonth,
    });
    const b = button(inside, () => send({ type: 'shop', do: 'box' }));
    b.textContent = t('play.box.open', { price: box.price });
    b.disabled = !!box.closed;
    if (box.closed) add('p', inside).textContent = t(`play.refused.${box.closed}`);
    // The buyer's own openings, newest first, with the numbers each can be checked by.
    if (!box.history?.length) return;
    add('p', inside).textContent = t('play.box.history');
    for (const o of [...box.history].reverse()) {
      add('p', inside).textContent = t('play.box.opened', {
        // Tashkent's time, as the limits count.
        when: new Date(o.at + 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
        paint: paint(o.code),
        price: o.price,
        roll: o.roll.toFixed(11),
        table: o.table,
        pool: o.pool.map(paint).join(', '),
      });
    }
  };

  addEventListener('keydown', (e) => {
    if (!e.repeat && e.code === 'KeyP') toggle();
  });
  draw();

  return {
    hear(e: PlayEvent) {
      if (e.type === 'me')
        send({ type: 'shop', do: 'look' }); // for the colours already owned
      else if (e.type === 'paint') say(t('play.box.got', { paint: paint(e.code) }));
      else if (e.type === 'prize') say(t('play.prize.got', { paint: paint(e.code) }));
      else if (e.type === 'shop') {
        shelf = e;
        const mine = [...e.paints, ...e.prizes].filter((p) => p.owned);
        wardrobe.paints.splice(0, wardrobe.paints.length, ...mine.map((p) => p.color));
        draw();
      }
    },
  };
}
