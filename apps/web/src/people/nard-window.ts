// The board for long nard with the choyxona keeper (nard.ts has the rules). A window like the conversation's: the
// street goes on around it, the person does not walk while it is open, and a game left is there on coming back.
import type { Key } from '@uz3d/i18n';
import { type Board, choose, facing, type Move, moves, play, start, type Turn, turnOf, won } from './nard.ts';

const CSS = `
.uz-nard{position:fixed;inset:auto 0 max(8px,env(safe-area-inset-bottom));margin:auto;box-sizing:border-box;
width:min(36rem,calc(100% - 16px));max-height:calc(100dvh - 16px);overflow:auto;border:0;border-radius:14px;
padding:10px;background:var(--uz-cotton);color:var(--uz-ink);font-family:var(--uz-text);box-shadow:var(--uz-lift);
z-index:5}
.uz-nard p{margin:6px 0}
.uz-nard__board{display:grid;grid-template-columns:repeat(12,1fr);gap:2px;background:#8a5a32;padding:4px;
border-radius:8px}
.uz-nard__point{display:flex;flex-direction:column;align-items:center;gap:1px;height:clamp(5.5rem,24vh,8.5rem);
min-width:0;padding:2px 0;border:2px solid transparent;border-radius:4px;background:#e8d3ac;color:#23262b;
font:600 11px/1 var(--uz-text)}
.uz-nard__point:nth-child(odd){background:#d9b98a}
.uz-nard__point--low{flex-direction:column-reverse}
.uz-nard__point i{width:min(100%,18px);aspect-ratio:1;border-radius:50%;box-sizing:border-box;flex:none}
.uz-nard__point i[data-side="0"]{background:#fdf8ee;border:2px solid #7a4a22}
.uz-nard__point i[data-side="1"]{background:#23262b;border:2px solid #000}
.uz-nard__point--can{border-color:#1a7f5a}
.uz-nard__point--from{border-color:#e8862c}
.uz-nard__point--to{border-color:#e8862c;border-style:dashed;background:#fff0cf}
.uz-nard__row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
`;

const PACE = 600; // ms between the keeper's moves, so they can be followed

export function startNard(t: (key: Key) => string, die = () => 1 + Math.floor(Math.random() * 6)) {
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
  const panel = make('dialog', 'uz-talk uz-nard');
  const title = make('strong');
  title.id = 'uz-nard-title';
  panel.setAttribute('aria-labelledby', title.id);
  const state = make('p');
  state.setAttribute('role', 'status'); // read out when it changes
  const grid = make('div', 'uz-nard__board');
  const row = make('div', 'uz-nard__row');
  const rules = make('p');
  panel.append(title, state, grid, row, rules);
  document.head.append(style);
  document.body.append(panel);

  let board: Board = start();
  let turn: Turn | undefined; // the player's, once the dice are thrown
  let thrown: readonly number[] = [];
  let by: 0 | 1 = 0; // who threw them
  let can: Move[] = [];
  let from: number | undefined;
  let turns = 0;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let keeper = false; // the keeper is moving

  const later = (action: () => void) => {
    waiting = setTimeout(action, PACE);
  };
  const dice = (side: 0 | 1) => {
    thrown = [die(), die()];
    by = side;
    return turnOf(side, thrown as [number, number], turns++ < 2);
  };

  function keepersTurn() {
    keeper = true;
    let its = dice(1);
    const list = choose(board, its);
    const next = () => {
      const move = list.shift();
      if (!move) {
        keeper = false;
        draw();
        return;
      }
      [board, its] = play(board, its, move);
      draw();
      later(next);
    };
    draw(list.length ? undefined : 'nard.no_move');
    later(next);
  }

  function step(move: Move) {
    [board, turn] = play(board, turn!, move);
    from = undefined;
    can = moves(board, turn);
    if (!can.length) {
      turn = undefined;
      if (won(board) === undefined) later(keepersTurn);
      keeper = won(board) === undefined;
    }
    draw();
  }

  function roll() {
    turn = dice(0);
    can = moves(board, turn);
    if (can.length) return draw();
    turn = undefined;
    keeper = true;
    draw('nard.no_move');
    later(keepersTurn);
  }

  function again() {
    clearTimeout(waiting);
    [board, turn, can, from, turns, thrown, keeper] = [start(), undefined, [], undefined, 0, [], false];
    draw();
  }

  /** A point of the board by its number, 1 to 24, as the player counts it: their own head is 24. */
  function point(n: number) {
    const mine = 24 - n;
    const theirs = facing(mine);
    const [side, count] = board[0][mine] ? [0, board[0][mine]] : [1, board[1][theirs]];
    const b = make('button', `uz-nard__point${n <= 12 ? ' uz-nard__point--low' : ''}`);
    b.type = 'button';
    for (let i = 0; i < Math.min(count, 5); i++) b.append(make('i'));
    for (const c of b.children) (c as HTMLElement).dataset.side = String(side);
    if (count > 5) b.append(String(count));
    const who = count ? `, ${count} ${t(side ? 'nard.him' : 'nard.you')}` : '';
    b.setAttribute('aria-label', `${t('nard.point')} ${n}${who}`);
    const target = from !== undefined && can.some((m) => m.from === from && m.from + m.die === mine);
    if (from === mine) b.classList.add('uz-nard__point--from');
    else if (target) b.classList.add('uz-nard__point--to');
    else if (can.some((m) => m.from === mine)) b.classList.add('uz-nard__point--can');
    b.onclick = () => {
      // Of two dice that reach the point, the smaller is spent.
      const to = can.filter((m) => m.from === from && m.from + m.die === mine).sort((a, z) => a.die - z.die)[0];
      if (from !== undefined && to) return step(to);
      from = can.some((m) => m.from === mine) && from !== mine ? mine : undefined;
      draw();
    };
    return b;
  }

  function draw(note?: Key) {
    const winner = won(board);
    title.textContent = t('nard.title');
    rules.textContent = t('nard.rules');
    const off = `${t('nard.borne')}: ${board[0][24]} / ${board[1][24]}`;
    const said =
      winner !== undefined
        ? t(winner ? 'nard.lost' : 'nard.won')
        : t(note ?? (keeper ? 'nard.his_turn' : 'nard.your_turn'));
    const dice = thrown.length ? `🎲 ${t(by ? 'nard.him' : 'nard.you')}: ${thrown.join(' · ')}.` : '';
    state.textContent = `${said} ${dice} ${off}`;
    // The top row runs 13 to 24, the lower one 12 to 1: the way round the board.
    const focused = [...grid.children].indexOf(document.activeElement as Element);
    grid.replaceChildren(...Array.from({ length: 24 }, (_, i) => point(i < 12 ? 13 + i : 24 - i)));
    (grid.children[focused] as HTMLElement | undefined)?.focus();
    const bear = from === undefined ? undefined : can.filter((m) => m.from === from && m.from + m.die >= 24)[0];
    const buttons: HTMLButtonElement[] = [];
    if (!turn && !keeper && winner === undefined) buttons.push(press(t('nard.roll'), roll));
    if (bear) buttons.push(press(t('nard.off'), () => step(bear)));
    if (winner !== undefined || turns > 1) buttons.push(press(t('nard.again'), again));
    buttons.push(press(t('nard.close'), () => panel.close()));
    const had = row.contains(document.activeElement) || document.activeElement === document.body;
    row.replaceChildren(...buttons);
    // Never onto "new game": a second Enter would throw the game away.
    const safe = !turn && !keeper && winner === undefined ? buttons[0] : bear ? buttons[0] : undefined;
    if (had && panel.open && focused < 0)
      (safe ?? grid.querySelector<HTMLElement>('.uz-nard__point--can') ?? buttons.at(-1))?.focus();
  }

  addEventListener(
    'keydown',
    (e) => {
      // A window opened over the board (the menu, the map) closes first.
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
  };
}
