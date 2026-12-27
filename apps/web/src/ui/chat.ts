// Chat with those nearby: Enter or the button opens a line, and what is heard stands under the top bar for a while.

/** Lines kept, and how long one stays on screen while nothing is being written, ms. */
const LINES = 6;
const FADE = 12_000;

export interface ChatParts {
  box: HTMLElement;
  button: HTMLButtonElement;
  log: HTMLElement;
  form: HTMLFormElement;
  input: HTMLInputElement;
}

/** `send` answers whether there was a line to send on; `lost` is said when there was none. */
export function createChat(parts: ChatParts, send: (text: string) => boolean, lost: () => string) {
  const { box, button, log, form, input } = parts;
  const doc = box.ownerDocument;
  /** Where the focus was taken from, to give it back: the button, for one who opened with the keyboard. */
  let from: HTMLButtonElement | undefined;

  const line = (who: string, text: string) => {
    const said = doc.createElement('p');
    if (who) said.appendChild(doc.createElement('b')).textContent = `${who}: `;
    // as text: what somebody wrote is never markup
    said.appendChild(doc.createTextNode(text));
    log.appendChild(said);
    while (log.children.length > LINES) log.firstElementChild!.remove();
    setTimeout(() => {
      said.dataset.old = '';
    }, FADE).unref?.();
  };
  const close = () => {
    if (form.hidden) return;
    form.hidden = true;
    delete box.dataset.open;
    input.blur();
    from?.focus();
  };
  const open = () => {
    if (button.hidden) return;
    form.hidden = false;
    box.dataset.open = '';
    input.focus();
  };

  button.addEventListener('click', (e) => {
    // a finger or a mouse: afterwards the space bar brakes again instead of pressing the button
    from = e.detail ? undefined : button;
    if (e.detail) button.blur();
    open();
  });
  doc.defaultView!.addEventListener('keydown', (e) => {
    if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || e.repeat || doc.querySelector('dialog[open]')) return;
    // Enter on a button or in a field is theirs
    if ((e.target as Element | null)?.closest?.('button, input, textarea, select, a')) return;
    e.preventDefault();
    from = undefined;
    open();
  });
  // on the way up: ui/index.ts stops every key that goes down in a field, so that typing drives nothing
  input.addEventListener('keyup', (e) => {
    if (e.key === 'Escape') close();
  });
  // Send is a button: its keys are the chat's too, not the car's, and Escape does not open the menu
  form.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    // not sent: the words stay in the field
    if (text && !send(text)) return line('', lost());
    input.value = '';
    close();
  });

  return {
    hear: line,
    note: (text: string) => line('', text),
    /** Without a line to the server there is no chat. */
    available(on: boolean) {
      if (button.hidden !== on) return;
      button.hidden = !on;
      if (!on) close();
    },
  };
}
