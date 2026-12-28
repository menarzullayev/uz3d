// A game window: the browser's own dialog, so focus stays inside, Escape closes and the game behind is inert.
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

interface Props {
  title: string;
  /** The words a screen reader says for the close button. */
  closeLabel: string;
  onClose(): void;
  children: ReactNode;
  /** A door: answered, not dismissed. No ✕, no Escape, no backdrop; this stands in the corner instead. */
  stays?: ReactNode;
}

export function Sheet({ title, closeLabel, onClose, children, stays }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const onBackdrop = useRef(false);
  // A layout effect closes the window while it is still on the page, so focus goes back where it was.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // a door does not close for a phone's Back or a second Escape
    if (dialog.hasAttribute('tabindex')) dialog.setAttribute('closedby', 'none');
    if (!dialog.open) dialog.showModal();
    // a door starts at its title, not on the first language button, where the ring would read as "chosen"
    if (dialog.hasAttribute('tabindex')) dialog.focus();
    // a pressed button that goes away drops the focus on the page: its keys must not drive the car either
    const stray = (e: KeyboardEvent) => !dialog.contains(e.target as Node) && e.stopPropagation();
    addEventListener('keydown', stray, true);
    return () => {
      removeEventListener('keydown', stray, true);
      dialog.close('done');
    };
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={stays ? -1 : undefined}
      className={stays ? 'uz uz-sheet uz-door' : 'uz uz-sheet'}
      onCancel={(e) => stays && e.preventDefault()}
      aria-labelledby={heading}
      // the event comes late: if the window is open again (React runs effects twice in development), ignore it
      onClose={(e) => {
        const d = e.currentTarget;
        if (d.open) return;
        // an older browser ignores `closedby` and its Back shuts a door: it opens again. The game's own close says so.
        if (stays && d.returnValue !== 'done' && d.isConnected) return d.showModal();
        onClose();
      }}
      // a click counts only if it also began on the backdrop: a text selection dragged out of the window does not
      onPointerDown={(e) => {
        onBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => !stays && onBackdrop.current && e.target === e.currentTarget && e.currentTarget.close()}
      // keys typed in a window must not drive the car behind it
      onKeyDown={(e) => {
        e.stopPropagation();
        // before the browser makes a `cancel` of it: the second Escape would close a door that only refused the first
        if (stays && e.key === 'Escape') e.preventDefault();
      }}
    >
      <header className="uz-sheet__head">
        <h2 id={heading}>{title}</h2>
        {stays ?? (
          <button type="button" className="uz-btn" aria-label={closeLabel} onClick={() => ref.current!.close()}>
            ✕
          </button>
        )}
      </header>
      <div className="uz-ikat" aria-hidden="true" />
      <div className="uz-sheet__body">{children}</div>
    </dialog>
  );
}

/** Puts a window on the page and takes it away again when it closes. */
export function show(window: (close: () => void) => ReactNode): void {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  // not while React is still handling the close that brought us here
  const close = () =>
    queueMicrotask(() => {
      root.unmount();
      host.remove();
    });
  root.render(window(close));
}
