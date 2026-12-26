// A game window: the browser's own dialog, so focus stays inside, Escape closes and the game behind is inert.
import { type ReactNode, useEffect, useId, useRef } from 'react';

interface Props {
  title: string;
  /** The words a screen reader says for the close button. */
  closeLabel: string;
  onClose(): void;
  children: ReactNode;
}

export function Sheet({ title, closeLabel, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="uz uz-sheet"
      aria-labelledby={heading}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      // keys typed in a window must not drive the car behind it
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="uz-sheet__head">
        <h2 id={heading}>{title}</h2>
        <button type="button" className="uz-btn" aria-label={closeLabel} onClick={() => ref.current!.close()}>
          ✕
        </button>
      </header>
      <div className="uz-ikat" aria-hidden="true" />
      <div className="uz-sheet__body">{children}</div>
    </dialog>
  );
}
