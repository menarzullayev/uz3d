// What to say when the server will not have the player: each reason once, until the line has been open again.
import type { Link } from '../net/index.ts';

export type Stopped = 'elsewhere' | 'closed' | 'old' | 'signed-out' | 'full' | 'adults';

/** `gone` takes away a notice that waiting has answered. */
export function notices(open: (why: Stopped) => void, gone: () => void) {
  let told: Stopped | undefined;
  const say = (why: Stopped) => {
    if (told !== why) open((told = why));
  };
  return {
    state(state: Link['state']) {
      if (state === 'in') {
        // once, not on every frame: the player may have opened another window since
        if (told === 'full' || told === 'adults') gone();
        told = undefined;
      } else if (state !== 'off' && state !== 'connecting') say(state);
    },
    /** What the server said at the door and the line has no state of its own for. */
    refused(code: string) {
      if (code === 'adults-only') say('adults');
    },
  };
}
