// What to say when the server will not have the player: each reason once, until the line has been open again.
import type { Link } from '../net/index.ts';
import { ADULT_KEY, write, YOUNG_KEY } from './settings.ts';

export type Stopped = 'elsewhere' | 'closed' | 'old' | 'signed-out' | 'full' | 'adults';

/**
 * What the adults-only door does with whoever stands at it: ask the date before turning anybody away, thank a young
 * one, or (nothing known of them) say what the server is.
 */
export const doorFor = (
  me: { declared: boolean; age: 'teen' | 'adult' } | undefined,
  young: boolean,
): 'ask' | 'teen' | 'text' => {
  if (me?.declared && me.age === 'adult') return 'text';
  // somebody here said they were young: no new account makes them older the same day
  if (young || me?.declared) return 'teen';
  return me ? 'ask' : 'text';
};

/** A declared under-18: the device keeps it, so that a new account is not asked again the same day. */
export const isYoung = (me: { declared: boolean; age: 'teen' | 'adult' } | undefined) =>
  !!me?.declared && me.age === 'teen';

/** Called with whoever a date was just kept for, in the door or in the account window. */
export function noteYoung(me: Parameters<typeof isYoung>[0]): void {
  if (!isYoung(me)) return;
  write(YOUNG_KEY, String(Date.now()));
  write(ADULT_KEY, ''); // somebody grown played here before: that does not speak for this one
}

/** Was somebody under 18 at this door within the last day, by what the device kept. */
export const youngToday = (kept: string | null, now: number) => kept !== null && now - Number(kept) < 86_400_000;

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
