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
/** Windows (about a second each) until the next attempt; doubles with every attempt that failed. */
const FIRST = 4;
const LONGEST = 1024;

export function createPace(): Pace {
  let times: number[] = [];
  let scale = 1;
  let rest = 0;
  let upWait = FIRST;
  let downWait = FIRST;
  /** The change being judged: where it came from and what a frame took there. */
  let trial: { from: number; ms: number } | undefined;

  const go = (to: number, ms: number) => {
    trial = { from: scale, ms };
    scale = to;
    return scale;
  };
  const judge = (ms: number): number | undefined => {
    const { from, ms: before } = trial!;
    trial = undefined;
    if (scale < from) {
      // Of the time the smaller picture should have saved, at least a quarter must be there.
      const hoped = before * (1 - (scale / from) ** 2);
      if (before - ms >= hoped / 4) return undefined;
      rest = downWait;
      downWait = Math.min(LONGEST, downWait * 4);
      scale = 1; // it was not the pixels: then the sharp picture costs nothing
      return scale;
    }
    if (ms <= SLOW) return undefined;
    rest = upWait;
    upWait = Math.min(LONGEST, upWait * 2);
    scale = from;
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
        const back = judge(typical);
        if (back !== undefined) return back;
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
