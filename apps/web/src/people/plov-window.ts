// Plov at the mahalla wedding: the cook says in riddles what the qozon needs next, and the player picks it. A window
// like the nard board's: the street goes on around it, and a pot left is there on coming back.
import type { Key } from '@uz3d/i18n';

/** What is done to the pot, in order. */
export const STEPS = ['oil', 'meat', 'onion', 'carrot', 'water', 'low', 'rice', 'cover'] as const;
export type Step = (typeof STEPS)[number];
export interface Pot {
  done: number;
  mistakes: number;
}

export const put = (pot: Pot, step: Step): Pot =>
  step === STEPS[pot.done] ? { ...pot, done: pot.done + 1 } : { ...pot, mistakes: pot.mistakes + 1 };

export const verdict = (mistakes: number) => (mistakes === 0 ? 'great' : mistakes <= 2 ? 'good' : 'poor');

/** The buttons of one game, mixed once. */
export function mixed(rnd: () => number) {
  const list = [...STEPS];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** What shows in the pot, from the bottom up. */
const LAYERS: Partial<Record<Step, string>> = {
  oil: '#d9a521',
  meat: '#8a3b22',
  onion: '#e8cf96',
  carrot: '#e8862c',
  water: '#a9651f',
  rice: '#f6f0dd',
};

const CSS = `
.uz-plov{position:fixed;inset:auto 0 max(8px,env(safe-area-inset-bottom));margin:auto;box-sizing:border-box;
width:min(30rem,calc(100% - 16px));max-height:calc(100dvh - 16px);overflow:auto;border:0;border-radius:14px;
padding:12px;background:var(--uz-cotton);color:var(--uz-ink);font-family:var(--uz-text);box-shadow:var(--uz-lift);
z-index:5}
.uz-plov p{margin:8px 0}
.uz-plov__pot{box-sizing:border-box;width:11rem;height:6rem;margin:8px auto;display:flex;flex-direction:column-reverse;
overflow:hidden;background:#23231f;border-top:6px solid #4a4a44;border-radius:6px 6px 50% 50%/6px 6px 80% 80%;
padding:0 8px 12px}
.uz-plov__pot i{flex:none;height:12px}
.uz-plov__pot--covered{border-top:16px solid #8d8d84}
.uz-plov__row{display:flex;flex-wrap:wrap;gap:8px}
`;

export function startPlov(t: (key: Key) => string, rnd: () => number = Math.random) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const press = (label: string, action: () => void) => {
    const b = make('button', 'uz-btn', label);
    b.type = 'button';
    b.onclick = action;
    return b;
  };
  const style = make('style');
  style.textContent = CSS;
  const panel = make('dialog', 'uz-talk uz-plov');
  const title = make('strong');
  title.id = 'uz-plov-title';
  panel.setAttribute('aria-labelledby', title.id);
  const words = make('p');
  words.setAttribute('role', 'status'); // read out when it changes
  const pot = make('div', 'uz-plov__pot');
  pot.setAttribute('aria-hidden', 'true'); // the cook's words say where one is
  const row = make('div', 'uz-plov__row');
  panel.append(title, words, pot, row);
  document.head.append(style);
  document.body.append(panel);

  let state: Pot = { done: 0, mistakes: 0 };
  let order = mixed(rnd);
  let wrong = false;

  function choose(step: Step) {
    const next = put(state, step);
    wrong = next.done === state.done;
    state = next;
    draw();
  }

  function again() {
    [state, order, wrong] = [{ done: 0, mistakes: 0 }, mixed(rnd), false];
    draw();
  }

  function draw() {
    const over = state.done === STEPS.length;
    title.textContent = t('plov.title');
    const asked = over ? t(`plov.${verdict(state.mistakes)}`) : t(`plov.ask.${STEPS[state.done]}`);
    words.textContent = wrong ? `${t('plov.wrong')} ${asked}` : asked;
    const done = STEPS.slice(0, state.done);
    pot.classList.toggle('uz-plov__pot--covered', over);
    pot.replaceChildren(
      ...done.flatMap((step) => {
        if (!LAYERS[step]) return [];
        const layer = make('i');
        layer.style.background = LAYERS[step];
        return [layer];
      }),
    );
    const left = order.filter((step) => !done.includes(step));
    const buttons = over ? [press(t('nard.again'), again)] : left.map((s) => press(t(`plov.${s}`), () => choose(s)));
    buttons.push(press(t('nard.close'), () => panel.close()));
    const at = [...row.children].indexOf(document.activeElement as Element);
    row.replaceChildren(...buttons);
    // The one in the same place, so that the keyboard does not start over. At the end Close, never "new game": a second
    // Enter would throw the verdict away.
    if (panel.open && at >= 0) buttons[over ? buttons.length - 1 : Math.min(at, buttons.length - 1)].focus();
  }

  addEventListener(
    'keydown',
    (e) => {
      // A window opened over this one (the menu, the map) closes first.
      if (e.code !== 'Escape' || !panel.open || document.querySelector('dialog[open]:not(.uz-talk)')) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // or the same press opens the menu
      panel.close();
    },
    true,
  );

  return () => {
    panel.show();
    draw();
    const buttons = row.querySelectorAll('button');
    buttons[state.done === STEPS.length ? buttons.length - 1 : 0].focus();
  };
}
