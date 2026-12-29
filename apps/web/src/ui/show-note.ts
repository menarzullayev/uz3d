// One quiet line a few minutes before the evening's fireworks, so that whoever is playing can drive there. The hour is
// the server's clock's, the same for everybody (rules/shows.ts).
import { nextShow } from '@uz3d/core/rules/shows';

/** How long before it begins the line is said. */
export const EARLY = 5 * 60_000;

/** The beginning to be told of now, and the minutes left; nothing when none is near or this one has been told. */
export function soon(now: number, told?: number): { at: number; minutes: number } | undefined {
  const at = nextShow('fireworks', now);
  return at - now <= EARLY && at !== told ? { at, minutes: Math.ceil((at - now) / 60_000) } : undefined;
}

/** Seconds the line stays. */
const STAYS = 15;

/** Returns what to call each frame; `on` is false where nobody would see the line, or the fireworks are switched off. */
export function createShowNote(box: HTMLElement, said: (minutes: number) => string) {
  let told: number | undefined;
  let [look, left] = [0, 0];
  return (dt: number, now: () => number, on: boolean): void => {
    if (left > 0 && (left -= dt) <= 0) box.textContent = '';
    // once a second is enough, and spares a weak phone the calendar
    if ((look -= dt) > 0 || !on) return;
    look = 1;
    const next = soon(now(), told);
    if (!next) return;
    told = next.at;
    box.textContent = said(next.minutes);
    left = STAYS;
  };
}
