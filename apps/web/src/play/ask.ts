// Two small things of the cards: asking twice before something is lost, and how long is left.

/** True on the second press of the same thing within `ms`: the first only arms it, and the button says so. */
export function createSure(ms = 4000) {
  let armed: number | string | undefined;
  let until = 0;
  const is = (key: number | string, now: number) => armed === key && now < until;
  return {
    armed: is,
    press(key: number | string, now: number) {
      const yes = is(key, now);
      armed = yes ? undefined : key;
      until = now + ms;
      return yes;
    },
  };
}

/** `4:05`, so that nobody takes the number for metres. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * A countdown that waits in a jam, as the server's limit does: below `pace` m/s only the driven part of each second
 * counts. Returns the ms to add to the deadline for this frame; no `pace` means the clock just runs.
 */
export function createJam() {
  let mark: { x: number; z: number; at: number } | undefined;
  let held = 0;
  let last = 0;
  return (x: number, z: number, now: number, pace?: number) => {
    const frame = now - last;
    last = now;
    if (!pace || !mark) {
      mark = pace ? { x, z, at: now } : undefined;
      held = 0;
      return 0;
    }
    if (now - mark.at >= 1000) {
      held = Math.max(0, 1 - Math.hypot(x - mark.x, z - mark.z) / ((now - mark.at) / 1000) / pace);
      mark = { x, z, at: now };
    }
    return frame * held;
  };
}
