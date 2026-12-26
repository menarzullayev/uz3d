/**
 * Keeps the picture moving on weak devices: when frames take too long the picture is drawn with fewer pixels, and with more
 * again when there is time to spare. Changing the size costs a hitch, so it happens rarely and never swings back and forth.
 */
export interface Pace {
  /** Feed the time of every frame in ms. Returns a new scale (0..1 of the full pixel ratio) when it should change. */
  frame(ms: number): number | undefined;
}

/** Slower than this is not acceptable. ms per frame. */
const SLOW = 1000 / 34;
/** More pixels are tried only if the frame is expected to stay under this. */
const GOOD = 1000 / 40;
const LEAST = 0.6;
const WINDOW = 45;
/** Longer frames are loading, a hidden tab or a dialog, not the cost of drawing. */
const HITCH = 250;

export function createPace(): Pace {
  let times: number[] = [];
  let scale = 1;
  /** Windows to wait before going up again; doubles each time going up turned out wrong. */
  let patience = 4;
  let calm = 0;
  let wentUp = false;
  return {
    frame(ms) {
      if (ms > HITCH) return undefined;
      times.push(ms);
      if (times.length < WINDOW) return undefined;
      const typical = times.sort((a, b) => a - b)[Math.floor(WINDOW / 2)];
      times = [];
      if (typical > SLOW && scale > LEAST) {
        if (wentUp) patience = Math.min(64, patience * 2);
        wentUp = false;
        calm = 0;
        // Cost follows the number of pixels, the square of the scale; never more than a third at once.
        scale = Math.max(LEAST, scale * Math.max(0.8, Math.sqrt(SLOW / typical) * 0.97));
        return scale;
      }
      const next = Math.min(1, scale * 1.1);
      calm = typical * (next / scale) ** 2 < GOOD ? calm + 1 : 0;
      if (calm >= patience && scale < 1) {
        calm = 0;
        wentUp = true;
        scale = next;
        return scale;
      }
      if (calm > 2 * patience) wentUp = false; // the last step up has proved itself
      return undefined;
    },
  };
}
