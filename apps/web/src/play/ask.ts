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
