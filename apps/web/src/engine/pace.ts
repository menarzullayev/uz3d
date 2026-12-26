/**
 * Keeps the picture moving on weak devices: when frames take too long the picture is drawn with fewer pixels, and with more
 * again when that works. It learns by trying: fewer pixels that bring no speed are taken back (the screen may be limited to
 * 30 frames by a battery saver, or the processor is the slow part), more pixels that cost too much as well.
 */
export interface Pace {
  /** Feed the time of every frame in ms. Returns a new scale (0..1 of the full pixel ratio) when it should change. */
  frame(ms: number): number | undefined;
}

/** Slower than this is not acceptable, ms per frame. */
const SLOW = 1000 / 34;
const LEAST = 0.6;
const WINDOW = 45;
/** Longer frames are loading, a hidden tab or a dialog, not the cost of drawing. */
const HITCH = 250;
/** Windows (about a second each) until the next attempt; grows with every attempt that failed. */
const FIRST = 4;
/** A phone that stays slow should not wait long for the next attempt, one that is only less sharp may. */
const LONGEST_SLOW = 128;
const LONGEST_BLURRED = 1024;

export function createPace(): Pace {
  let times: number[] = [];
  let scale = 1;
  let rest = 0;
  let upWait = FIRST;
  let downWait = FIRST;
  /** The change being judged: where it came from, what a frame took there, and whether it already looked wrong once. */
  let trial: { from: number; ms: number; doubt: boolean } | undefined;

  const go = (to: number, ms: number) => {
    trial = { from: scale, ms, doubt: false };
    scale = to;
    return scale;
  };
  const worked = ({ from, ms: before }: { from: number; ms: number }, ms: number) =>
    scale < from
      ? before - ms >= (before * (1 - (scale / from) ** 2)) / 4 // a quarter of the time the smaller picture should save
      : ms <= SLOW;
  const takeBack = (from: number) => {
    if (scale < from) {
      rest = downWait;
      downWait = Math.min(LONGEST_SLOW, downWait * 4);
      scale = 1; // it was not the pixels: then the sharp picture costs nothing
    } else {
      rest = upWait;
      upWait = Math.min(LONGEST_BLURRED, upWait * 2);
      scale = from;
    }
    return scale;
  };
  return {
    frame(ms) {
      if (ms > HITCH) return undefined;
      times.push(ms);
      if (times.length < WINDOW) return undefined;
      // The mean, because a screen shows 16, 33, 16, 33 ms for a cost of 25; without the few longest, which are hitches.
      const kept = times.sort((a, b) => a - b).slice(0, WINDOW - 5);
      times = [];
      const typical = kept.reduce((a, b) => a + b, 0) / kept.length;
      if (trial) {
        const { from, doubt } = trial;
        if (worked(trial, typical)) {
          if (scale < from) downWait = FIRST;
        } else if (doubt) {
          trial = undefined;
          return takeBack(from);
        } else {
          trial.doubt = true; // a heavy moment looks the same, so the next window decides
          return undefined;
        }
        trial = undefined;
      }
      if (rest > 0) rest--;
      if (typical > SLOW) {
        if (scale <= LEAST || (rest > 0 && scale === 1)) return undefined;
        return go(Math.max(LEAST, scale * Math.max(0.8, Math.sqrt(SLOW / typical) * 0.97)), typical);
      }
      if (scale === 1) return undefined;
      if (rest === 0) return go(Math.min(1, scale * 1.1), typical);
      return undefined;
    },
  };
}
