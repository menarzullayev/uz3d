// The board for long nard with the choyxona keeper (nard.ts has the rules). A window like the conversation's: the
// street goes on around it, the person does not walk while it is open, and a game left is there on coming back.
import type { Key } from '@uz3d/i18n';
import { type Board, choose, facing, type Move, moves, play, start, type Turn, trail, turnOf, won } from './nard.ts';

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
.uz-nard__point--came{box-shadow:inset 0 0 0 3px #2a6fdb}
.uz-nard__point--left{outline:2px dashed #2a6fdb;outline-offset:-5px}
.uz-die{display:inline-grid;grid-template:repeat(3,1fr)/repeat(3,1fr);box-sizing:border-box;width:22px;height:22px;
margin:0 2px;padding:2px;vertical-align:middle;border:1px solid #7a4a22;border-radius:5px;background:#fdf8ee}
.uz-die i{place-self:center;width:4px;height:4px;border-radius:50%}
.uz-die i.on{background:#23262b}
.uz-die[data-side="1"]{border-color:#000;background:#23262b}
.uz-die[data-side="1"] i.on{background:#fdf8ee}
.uz-nard__said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
`;

const PACE = 600; // ms between the keeper's moves, so they can be followed
/** Which of a die's nine places have a pip, for each number on it. */
const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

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
  let his: Move[] = []; // what the keeper moved last, marked until the player moves

  /** A die as it lies, light for the player's throw and dark for the keeper's. */
  const cube = (n: number) => {
    const d = make('span', 'uz-die');
    d.dataset.side = String(by);
    d.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 9; i++) d.append(make('i', PIPS[n].includes(i) ? 'on' : ''));
    return d;
  };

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
    his = [];
    const next = () => {
      const move = list.shift();
      if (!move) {
        keeper = false;
        draw();
        return;
      }
      [board, its] = play(board, its, move);
      his.push(move);
      draw();
      later(next);
    };
    draw(list.length ? undefined : 'nard.no_move');
    later(next);
  }

  function step(move: Move) {
    [board, turn] = play(board, turn!, move);
    from = undefined;
    his = [];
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
    his = [];
    draw();
  }

  /** A point of the board by its number, 1 to 24, as the player counts it: their own head is 24. */
  function point(n: number, moved: ReturnType<typeof trail>) {
    const mine = 24 - n;
    const theirs = facing(mine);
    const [side, count] = board[0][mine] ? [0, board[0][mine]] : [1, board[1][theirs]];
    const b = make('button', `uz-nard__point${n <= 12 ? ' uz-nard__point--low' : ''}`);
    b.type = 'button';
    for (let i = 0; i < Math.min(count, 5); i++) b.append(make('i'));
    for (const c of b.children) (c as HTMLElement).dataset.side = String(side);
    if (count > 5) b.append(String(count));
    const who = count ? `, ${count} ${t(side ? 'nard.him' : 'nard.you')}` : '';
    const mark = moved.to.has(theirs) ? 'came' : moved.from.has(theirs) ? 'left' : undefined;
    if (mark) b.classList.add(`uz-nard__point--${mark}`);
    b.setAttribute('aria-label', `${t('nard.point')} ${n}${who}${mark ? `, ${t(`nard.${mark}`)}` : ''}`);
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
    const who = t(by ? 'nard.him' : 'nard.you');
    // The numbers in words for who cannot see the dice: a status line reads out text, not pictures.
    const inWords = make('span', 'uz-nard__said', thrown.join(', '));
    const whose = `${who.charAt(0).toUpperCase()}${who.slice(1)}: `;
    const shown = thrown.length ? [whose, inWords, ...thrown.map(cube), '. '] : [];
    state.replaceChildren(`${said} `, ...shown, off);
    // The top row runs 13 to 24, the lower one 12 to 1: the way round the board.
    const focused = [...grid.children].indexOf(document.activeElement as Element);
    const moved = trail(his);
    grid.replaceChildren(...Array.from({ length: 24 }, (_, i) => point(i < 12 ? 13 + i : 24 - i, moved)));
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
