// Chat with those nearby: Enter or the button opens a line to write in. What is heard stands under the top bar for a
// while and stays in the open window for ten minutes, in memory only. The game's own words have a place of their own,
// under the field and outside the list, so that no player can write something that passes for them.

/** How long a line stays on screen while nothing is being written, and how long the open window keeps it, ms. */
const FADE = 12_000;
const KEPT = 10 * 60_000;
/** The most lines on screen while nothing is being written, and the most kept at all. */
const LINES = 6;
const MOST = 200;
/** The field counts its signs once no more than this many are left. */
const NEARLY = 40;

export interface ChatParts {
  box: HTMLElement;
  button: HTMLButtonElement;
  log: HTMLElement;
  form: HTMLFormElement;
  input: HTMLInputElement;
  note: HTMLElement;
  count: HTMLElement;
}

export interface Line {
  /** One's own: on the other side of the list. */
  mine?: boolean;
  /** What pressing the line does, and how that is called. A line without it is not a button. */
  act?: () => void;
  title?: string;
}

/** A button under the game's words. */
export interface Offer {
  label: string;
  act(): void;
}

/** `send` answers whether there was a line to send on; `lost` is said when there was none. */
export function createChat(parts: ChatParts, send: (text: string) => boolean, lost: () => string) {
  const { box, button, log, form, input, note, count } = parts;
  const doc = box.ownerDocument;
  /** Where the focus was taken from, to give it back: the button, for one who opened with the keyboard. */
  let from: HTMLButtonElement | undefined;
  /** What was sent and not yet answered, oldest first: a refusal puts its own words in the field again. */
  const pending: string[] = [];
  let forgetting: ReturnType<typeof setTimeout> | undefined;

  const later = (ms: number, what: () => void) => {
    const timer = setTimeout(what, ms);
    timer.unref?.(); // a test need not wait for it
    return timer;
  };
  const opened = () => !form.hidden;
  const latest = () => {
    log.scrollTop = log.scrollHeight;
  };
  /** A pointer is done with a button once it is pressed: afterwards the space bar brakes instead of pressing it. */
  const press = (b: HTMLButtonElement, act: () => void) =>
    b.addEventListener('click', (e) => {
      if (e.detail) b.blur();
      act();
    });
  /** A line out of sight must not take the focus from the Tab key either. */
  const reach = (line: Element) => {
    const b = line.querySelector('button');
    if (b) b.tabIndex = !opened() && line.hasAttribute('data-old') ? -1 : 0;
  };
  const fade = (line: Element) => {
    line.setAttribute('data-old', '');
    reach(line);
  };

  const hear = (who: string, text: string, { mine, act, title }: Line = {}) => {
    const said = doc.createElement('p');
    const words = said.appendChild(doc.createElement(act ? 'button' : 'span'));
    if (act) {
      const b = words as HTMLButtonElement;
      b.type = 'button';
      b.title = title ?? '';
      b.setAttribute('aria-haspopup', 'dialog');
      press(b, act);
    }
    words.appendChild(doc.createElement('b')).textContent = `${who}: `;
    // as text: what somebody wrote is never markup
    words.appendChild(doc.createTextNode(text));
    if (mine) {
      said.dataset.mine = '';
      pending.shift();
    } else button.dataset.new = ''; // somebody is talking: the button to answer comes onto the screen (hud.css)
    // one who has scrolled up to read is not pulled down by a new line
    const below = !opened() || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.appendChild(said);
    if (log.children.length > MOST) log.firstElementChild!.remove();
    const past = log.children[log.children.length - 1 - LINES];
    if (past) fade(past);
    later(FADE, () => fade(said));
    later(KEPT, () => said.remove());
    if (below) latest();
  };

  /** The game's words. Those with a button stay longer: there is something to read and to press. */
  const tell = (text: string, offer?: Offer) => {
    clearTimeout(forgetting);
    note.textContent = text;
    if (!text) return;
    if (offer) {
      const b = note.appendChild(doc.createElement('button'));
      b.type = 'button';
      b.className = 'uz-btn';
      b.textContent = offer.label;
      press(b, offer.act);
    }
    forgetting = later(offer ? 5 * FADE : FADE, () => tell(''));
  };

  /** The server cuts a line at the field's `maxlength`: how near that is shows before it is reached. */
  const counted = () => {
    const most = input.maxLength;
    count.textContent = input.value.length >= most - NEARLY ? `${input.value.length}/${most}` : '';
  };
  input.addEventListener('input', counted);

  const show = (open: boolean) => {
    counted();
    form.hidden = !open;
    if (open) box.dataset.open = '';
    else delete box.dataset.open;
    for (const line of log.children) reach(line);
    latest();
  };
  const close = () => {
    if (!opened()) return;
    show(false);
    tell('');
    input.blur();
    from?.focus();
  };
  const open = () => {
    if (button.hidden) return;
    show(true);
    input.focus();
  };

  button.addEventListener('click', (e) => {
    from = e.detail ? undefined : button;
    if (e.detail) button.blur();
    open();
  });
  doc.defaultView!.addEventListener('keydown', (e) => {
    if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || e.repeat || doc.querySelector('dialog[open]')) return;
    // Enter on a button or in a field is theirs
    if ((e.target as Element | null)?.closest?.('button, input, textarea, select, summary, a')) return;
    e.preventDefault();
    from = undefined;
    open();
  });
  // on the way up: ui/index.ts stops every key that goes down in a field, so that typing drives nothing
  input.addEventListener('keyup', (e) => {
    if (e.key === 'Escape') close();
  });
  // while the window is open its buttons' keys are the chat's too, not the car's, and Escape does not open the menu
  box.addEventListener('keydown', (e) => {
    if (!opened()) return;
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (text) {
      // not sent: the words stay in the field
      if (!send(text)) return tell(lost());
      pending.push(text);
    }
    input.value = '';
    close();
  });

  return {
    hear,
    /** The line to the server is a new one: the game has nothing more to say, and nothing is awaited from the old. */
    hush() {
      pending.length = 0;
      tell('');
    },
    /** The server would not take what was said: it says why, and the words come back to the field. */
    refuse(why: string, offer?: Offer) {
      const text = pending.shift();
      if (text) {
        if (!input.value) input.value = text;
        open();
      }
      tell(why, offer);
    },
    /** Without a line to the server there is no chat. */
    available(on: boolean) {
      if (button.hidden !== on) return;
      button.hidden = !on;
      if (!on) close();
    },
  };
}
