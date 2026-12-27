// What to say when the server will not have the player: each reason once, until the line has been open again.
import type { Link } from '../net/index.ts';

export type Stopped = 'elsewhere' | 'closed' | 'old' | 'signed-out' | 'full' | 'adults';

/** The ones that waiting, or saying one's age, can answer while the page stays as it is. */
const passing = (why?: Stopped) => why === 'full' || why === 'adults';

/** `gone` takes away such a notice once it is no longer true. */
export function notices(open: (why: Stopped) => void, gone: () => void) {
  let told: Stopped | undefined;
  const say = (why: Stopped) => {
    if (told === why) return;
    // one reason at a time: an old one must not stay underneath
    if (passing(told)) gone();
    open((told = why));
  };
  return {
    state(state: Link['state']) {
      if (state === 'in') {
        // once, not on every frame: the player may have opened another window since
        if (passing(told)) gone();
        told = undefined;
        // `full` is taken from the server's word below: the line's state keeps it after the reason has changed
      } else if (state !== 'off' && state !== 'connecting' && state !== 'full') say(state);
    },
    /** What the server said at the door, on every try. */
    refused(code: string) {
      if (code === 'full') say('full');
      else if (code === 'adults-only') say('adults');
    },
  };
}
