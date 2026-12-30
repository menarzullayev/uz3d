import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Window } from 'happy-dom';
import { CLOSING, createCurtain, OPENING, turnOf } from '../../src/light/tiles.ts';

const window = new Window();
let frames: ((ms: number) => void)[] = [];
Object.assign(globalThis, {
  document: window.document,
  addEventListener: window.addEventListener.bind(window),
  removeEventListener: window.removeEventListener.bind(window),
  requestAnimationFrame: (f: (ms: number) => void) => frames.push(f),
  cancelAnimationFrame: () => {
    frames = [];
  },
});
afterEach(() => {
  frames = [];
  window.document.body.innerHTML = '';
});

let clock = 1000;
/** Lets the page draw for so many seconds. */
async function run(seconds: number) {
  for (let i = 0; i < seconds * 50; i++) {
    clock += 20;
    for (const f of frames.splice(0)) f(clock);
  }
  await Promise.resolve();
}
const walls = () => window.document.querySelectorAll('canvas.tiles').length;
function curtain(calm = false) {
  const seen: number[] = [];
  let gone = 0;
  const make = () => ({ draw: (t: number) => void seen.push(t), dispose: () => void gone++ });
  return { it: createCurtain('a', calm, 1, make as never), seen, gone: () => gone };
}
/** Whether it has been told by now. */
const told = (p: Promise<void>) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(r, 0, false))]);

test('every tile turns within the opening: the middle first, and a star before the cross beside it', () => {
  for (const look of ['a', 'c'] as const)
    for (const [x, y, dice] of [
      [0, 0, 0],
      [0.5, -0.5, 0.5],
      [1.2, 1.2, 1],
    ]) {
      const [star, cross] = [true, false].map((s) => turnOf(look, x, y, s, dice));
      assert.ok(star >= 0 && star < cross && cross <= 1, `${look} ${x}: ${star} ${cross}`);
    }
  assert.ok(turnOf('a', 0, 0, true, 0.5) < turnOf('a', 0.9, 0.9, true, 0.5));
});

test('a wall that is shut at once is shut in its first frame, and is gone when it has opened', async () => {
  const { it, seen, gone } = curtain();
  const shut = it.shut(true);
  await run(0.1);
  assert.ok(await told(shut));
  assert.ok(seen.every((t) => t === 0));
  assert.equal(walls(), 1);
  const open = it.open();
  await run(OPENING / 2);
  assert.equal(await told(open), false);
  assert.ok(it.there);
  await run(OPENING);
  assert.ok(await told(open));
  assert.equal(walls(), 0);
  assert.equal(gone(), 1);
  assert.equal(it.there, false);
});

test('who waits for it to be shut goes on only when it is, also when somebody opens it meanwhile', async () => {
  const { it, seen } = curtain();
  let at = Number.NaN;
  const shut = it.shut().then(() => {
    at = seen.at(-1) ?? Number.NaN;
  });
  await run(CLOSING / 2);
  assert.ok((seen.at(-1) ?? 0) > 0 && (seen.at(-1) ?? 0) < OPENING);
  const open = it.open();
  assert.equal(await told(shut), false);
  await run(CLOSING);
  assert.ok(await told(shut));
  assert.equal(at, 0, 'the wall was whole when they were told');
  assert.equal(await told(open), false);
  await run(OPENING + 0.1);
  assert.ok(await told(open), 'and then it opened by itself');
  assert.equal(walls(), 0);
});

test('the last wish counts: shut again, it stays shut', async () => {
  const { it, seen } = curtain();
  const shut = it.shut();
  await run(CLOSING / 2);
  const open = it.open();
  assert.equal(it.shut(), shut);
  await run(CLOSING + OPENING);
  assert.ok(await told(open), 'nobody waits for ever');
  assert.equal(seen.at(-1), 0);
  assert.equal(walls(), 1);
  void it.open();
  await run(OPENING + 0.1);
});

test('it goes by the clock: a device that draws two pictures a second opens it in the same time', async () => {
  const { it, seen } = curtain();
  void it.shut(true);
  await run(0.1);
  const from = seen.length;
  void it.open();
  for (let i = 0; i < Math.ceil(OPENING / 0.5); i++) {
    clock += 500;
    for (const f of frames.splice(0)) f(clock);
  }
  const way = seen.slice(from);
  assert.ok(way.length >= 5 && way.every((t, i) => t > (way[i - 1] ?? 0)), `${way}`);
  assert.equal(way[0], 0.5);
  assert.equal(walls(), 0);
});

test('nothing to open is open, and for who asked for less motion no tile moves', async () => {
  assert.ok(await told(curtain().it.open()));
  assert.equal(walls(), 0);
  const { it, seen } = curtain(true);
  void it.shut(true);
  await run(0.1);
  void it.open();
  await run(OPENING);
  assert.ok(seen.length > 5 && seen.every((t) => t === 0));
  assert.equal(walls(), 0);
});

test('a question asked after the wall was shut stays above it, also when the screen is turned', async () => {
  const canvas = () => window.document.querySelector('canvas.tiles') as unknown as { popover?: string | null };
  const { it, gone } = curtain();
  void it.shut(true);
  await run(0.1);
  window.document.body.append(Object.assign(window.document.createElement('dialog'), { open: true }));
  window.dispatchEvent(new window.Event('resize'));
  assert.equal(walls(), 1);
  assert.equal(gone(), 1, 'the wall of the old size is freed');
  assert.ok(!canvas().popover);
  void it.open();
  await run(OPENING * 2);
  assert.equal(walls(), 0);
});

test('it shuts and opens as often as one likes, and who asks twice for the same waits for the same', async () => {
  const { it, gone } = curtain();
  for (let time = 1; time <= 2; time++) {
    const first = it.shut();
    assert.equal(it.shut(), first);
    await run(CLOSING / 2);
    assert.equal(await told(first), false, 'asking again does not let the first go early');
    await run(CLOSING);
    assert.ok(await told(first));
    assert.ok(await told(it.shut()), 'shut already');
    const open = it.open();
    assert.equal(it.open(), open);
    await run(OPENING + 0.1);
    assert.ok(await told(open));
    assert.equal(walls(), 0);
    assert.equal(gone(), time);
  }
});

test('in the background, where no frame is drawn, both promises are kept all the same', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { it } = curtain();
  let [shut, open] = [false, false];
  void it.shut().then(() => {
    shut = true;
  });
  const silence = async (ms: number) => {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  };
  await silence(1600);
  assert.equal(shut, false);
  await silence(1600);
  assert.ok(shut);
  assert.equal(walls(), 1);
  void it.open().then(() => {
    open = true;
  });
  await silence(1600);
  await silence(1600);
  assert.ok(open);
  assert.equal(walls(), 0);
});

test('a page that is held up for a while does not lose its wall half way', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { it, seen } = curtain();
  void it.shut(true);
  await run(0.1);
  void it.open();
  await run(0.5);
  t.mock.timers.tick(1600); // no frame in all this time
  assert.equal(walls(), 1);
  await run(0.1);
  t.mock.timers.tick(1600);
  assert.equal(walls(), 1);
  assert.ok((seen.at(-1) ?? 0) < 1);
  await run(OPENING);
  assert.equal(walls(), 0);
});

/** A wall whose maker or drawing fails from the second time on; what the page was told of it. */
async function failing(broken: 'make' | 'draw') {
  let made = 0;
  let drawn = 0;
  const says: unknown[] = [];
  const { error } = console;
  console.error = (...all: unknown[]) => void says.push(all[0]);
  const make = () => {
    if (broken === 'make' && made++) throw new Error('no picture');
    return {
      draw() {
        if (broken === 'draw' && drawn++ > 3) throw new Error('the card is lost');
      },
      dispose() {},
    };
  };
  const it = createCurtain('a', false, 1, make as never);
  const shut = it.shut();
  await run(0.06);
  if (broken === 'make') window.dispatchEvent(new window.Event('resize'));
  await run(CLOSING);
  console.error = error;
  return { it, shut, says };
}

test('a wall that breaks goes, says so once, and nobody waits for it', async () => {
  for (const broken of ['make', 'draw'] as const) {
    const { it, shut, says } = await failing(broken);
    assert.ok(await told(shut), broken);
    assert.equal(walls(), 0, broken);
    assert.equal(it.there, false, broken);
    assert.equal(says.filter((s) => String(s).startsWith('the wall of tiles is gone')).length, 1, broken);
    assert.equal(frames.length, 0, `${broken}: no more frames`);
  }
});

test('when the city cannot be loaded the wall goes, so that the words for it are read', async () => {
  const wait = window.document.createElement('div');
  wait.id = 'wait';
  wait.innerHTML = '<p>Loading</p><progress></progress>';
  window.document.body.append(wait);
  const { it } = curtain();
  void it.shut(true);
  await run(0.2);
  assert.equal(walls(), 1);
  wait.textContent = 'It could not be loaded.';
  await run(0.1);
  assert.equal(walls(), 0);
});

test('a device that can draw no wall goes on without one', async () => {
  const { error } = console;
  console.error = () => {};
  const it = createCurtain('a', false, 1, () => {
    throw new Error('no picture');
  });
  const shut = it.shut();
  console.error = error;
  assert.ok(await told(shut));
  assert.equal(it.there, false);
  assert.equal(walls(), 0);
  assert.ok(await told(it.open()));
});
