import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../../src/engine/pace.ts';

interface Device {
  /** ms of a frame that do not depend on the picture size, and ms at full size that do. */
  fixed: number;
  pixels: number;
  /** Pictures a second the screen can show. */
  hz?: number;
  /** The processor's share: works beside the graphics chip, the longer of the two counts. */
  cpu?: number;
  /** Makes everything this many times slower at a moment in seconds. */
  load?: (second: number) => number;
}
/** Plays a device for some seconds; the screen shows a finished frame at its next refresh. */
function play(d: Device, seconds: number) {
  const pace = createPace();
  const refresh = 1000 / (d.hz ?? 60);
  let scale = 1;
  let done = 0;
  let shown = 0;
  const changes: { at: number; scale: number }[] = [];
  let slowSince = 0;
  let longestSlow = 0;
  const recent: number[] = [];
  while (shown < seconds * 1000) {
    const cost = (d.fixed + d.pixels * scale * scale) * (d.load?.(shown / 1000) ?? 1);
    done = Math.max(done, shown - refresh) + Math.max(cost, d.cpu ?? 0);
    const next = Math.max(shown + refresh, Math.ceil(done / refresh - 1e-9) * refresh);
    recent.push(next - shown);
    if (recent.length > 120) recent.shift();
    if (recent.reduce((a, b) => a + b, 0) / recent.length <= 1000 / 30) slowSince = shown;
    longestSlow = Math.max(longestSlow, (shown - slowSince) / 1000);
    const to = pace.frame(next - shown);
    shown = next;
    if (to !== undefined) {
      assert.ok(to >= 0.6 && to <= 1, `${to}`);
      scale = to;
      changes.push({ at: shown / 1000, scale });
    }
  }
  return { scale, changes, longestSlow, fps: (1000 * recent.length) / recent.reduce((a, b) => a + b, 0) };
}

test('a fast device is left alone', () => assert.deepEqual(play({ fixed: 4, pixels: 6 }, 120).changes, []));

test('a phone at 23 frames comes to 30 within ten seconds and keeps its sharpness as far as it can', () => {
  const r = play({ fixed: 10, pixels: 34 }, 300);
  assert.ok(r.fps >= 30, `${r.fps} frames`);
  assert.ok(r.scale >= 0.68, `${r.scale}`);
  const early = play({ fixed: 10, pixels: 34 }, 10);
  assert.ok(early.fps >= 30, `${early.fps} frames after ten seconds`);
});

test('a screen limited to 30 frames by a battery saver keeps the sharp picture', () => {
  const r = play({ fixed: 3, pixels: 6, hz: 30 }, 600);
  assert.equal(r.scale, 1);
  assert.ok(r.changes.length <= 14, `${r.changes.length}`);
  const blurred = r.changes.reduce((s, c, i) => s + (c.scale < 1 ? (r.changes[i + 1]?.at ?? 600) - c.at : 0), 0);
  assert.ok(blurred < 25, `${blurred} s of 600 less sharp than possible`);
});

test('heavy moments at a bad time do not leave a weak phone slow for minutes', () => {
  // 19 frames a second at full size, 30 at the smallest; the moments are spread over a quarter of an hour, five ways
  for (let seed = 1; seed <= 5; seed++) {
    let x = seed * 7919;
    const moments = Array.from({ length: 12 }, () => {
      x = (x * 48271) % 2147483647;
      return (x / 2147483647) * 900;
    });
    const load = (s: number) => (moments.some((m) => s >= m && s < m + 1.5) ? 1.5 : 1);
    const { longestSlow } = play({ fixed: 12, pixels: 40, load }, 900);
    assert.ok(longestSlow < 30, `${longestSlow} s below 30 frames`);
  }
});

test('when the processor is the slow part the picture stays sharp', () => {
  assert.equal(play({ fixed: 2, pixels: 8, cpu: 40 }, 600).scale, 1);
});

test('a 90 Hz phone that is slow only while loading comes back to full sharpness', () => {
  assert.equal(play({ fixed: 4, pixels: 16, hz: 90, load: (s) => (s < 12 ? 2.2 : 1) }, 120).scale, 1);
});

test('sharpness returns after a heavy place', () => {
  assert.equal(play({ fixed: 6, pixels: 16, load: (s) => (s > 20 && s < 60 ? 2 : 1) }, 300).scale, 1);
});

test('on the edge it tries more and more rarely instead of swinging', () => {
  const { changes } = play({ fixed: 8, pixels: 26 }, 3600);
  const late = changes.filter((c) => c.at > 1800).length;
  assert.ok(late <= 4, `${late} changes in the second half hour`);
});

test('a hopeless device is not made a mosaic, loading hitches do not count', () => {
  assert.ok(play({ fixed: 60, pixels: 40 }, 300).scale >= 0.6);
  const pace = createPace();
  for (let i = 0; i < 500; i++) assert.equal(pace.frame(i % 3 ? 16 : 900), undefined);
});
