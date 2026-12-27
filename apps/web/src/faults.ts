// What goes wrong on somebody's own device is told to our server (QA-12): never words anybody typed, no account. Only
// the names of the last steps, the version of the code and of the city, and what kind of device it is.
import { FAULT, scrub } from '@uz3d/core/faults';

/** One tab sends no more than this, and each fault once. */
const MOST = 5;
/** Frames are told once, after this much of the game on screen. */
const AFTER_MS = 120_000;

export interface Facts {
  release: string;
  city: string;
  tier: string;
  device: string;
}

export function deviceOf(ua: string, touch: boolean, side: number): string {
  const kind = !touch ? 'computer' : side < 600 ? 'phone' : 'tablet';
  const system =
    ['Android', 'iPhone', 'iPad', 'Windows', 'Mac OS', 'Linux'].find((name) => ua.includes(name)) ?? 'other';
  // the order matters: nearly every browser also says that it is Chrome and Safari
  const marks = [
    ['Edg', 'Edge'],
    ['SamsungBrowser', 'Samsung'],
    ['OPR', 'Opera'],
    ['Firefox', 'Firefox'],
    ['CriOS', 'Chrome'],
    ['Chrome', 'Chrome'],
    ['Version', 'Safari'],
  ];
  for (const [mark, name] of marks) {
    const major = new RegExp(`${mark}[A-Za-z]*/(\\d+)`).exec(ua)?.[1];
    if (major) return `${kind} ${system} ${name} ${major}`;
  }
  return `${kind} ${system}`;
}

export function createReporter(send: (path: string, body: object) => unknown, facts: () => Facts) {
  const steps: string[] = [];
  const told = new Set<string>();
  const frames: number[] = [];
  let shown = 0;
  return {
    /** A name from our own code: never anything a player wrote. */
    step(name: string) {
      steps.push(scrub(name, FAULT.step));
      if (steps.length > FAULT.steps) steps.shift();
    },
    fault(error: unknown, at = '') {
      // whoever reports must never be what breaks: the game's own console.error comes here
      try {
        const e = error instanceof Error ? error : new Error(String(error));
        const raw = e.stack || at;
        // what an extension of the browser breaks is not ours
        if (/(chrome|moz|safari-web)-extension:/.test(raw)) return;
        const message = scrub(`${e.name}: ${e.message}`.replace(/\s+/g, ' '), FAULT.message);
        const stack = scrub(raw.split('\n').slice(0, FAULT.lines).join('\n'), FAULT.stack);
        const key = `${message}\n${stack.split('\n', 2)[1] ?? ''}`;
        if (told.size >= MOST || told.has(key)) return;
        told.add(key);
        send('faults', { message, stack, ...facts(), steps: [...steps] });
      } catch {}
    },
    /** A tester's own sentence (ui/feedback.tsx). True when the server has it. */
    report(text: string, level: number, picture?: string): Promise<boolean> {
      const sent = send('faults/report', {
        text: scrub(text, FAULT.words, true),
        level,
        // the bytes without the `data:image/jpeg;base64,` before them
        ...(picture && { picture: picture.slice(picture.indexOf(',') + 1) }),
        ...facts(),
        steps: [...steps],
      });
      return Promise.resolve(sent).then((ok) => ok === true);
    },
    /** `ms` since the frame before; only time on screen counts. */
    frame(ms: number, loadMs: number) {
      if (shown >= AFTER_MS || !(ms > 0) || ms > 2000) return;
      shown += ms;
      frames.push(ms);
      if (shown < AFTER_MS) return;
      frames.sort((a, b) => a - b);
      const fps = (share: number) => Math.round(10_000 / frames[Math.floor(share * (frames.length - 1))]) / 10;
      const { release, tier, device } = facts();
      // the median, and the rate that 95 of 100 frames reach
      send('faults/frames', { fps50: fps(0.5), fps5: fps(0.95), loadMs: Math.round(loadMs), release, tier, device });
    },
  };
}

export type Reporter = ReturnType<typeof createReporter>;

/** `write` as before, and an Error among what is written is told too. */
export function alsoTell(write: (...what: unknown[]) => void, reporter: Reporter) {
  return (...what: unknown[]) => {
    write(...what);
    const error = what.find((w) => w instanceof Error);
    if (error) reporter.fault(error);
  };
}

declare const __RELEASE__: string | undefined;

async function post(path: string, body: object): Promise<boolean> {
  const api: string | undefined = import.meta.env.VITE_API_URL;
  if (!api) return false; // no server of ours to tell
  const json = JSON.stringify(body);
  return fetch(`${api}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: json,
    // a report made as the page goes away still leaves; a browser allows this only for small ones
    keepalive: json.length < 60_000,
    // a server that does not answer must not keep the Send button shut (`?.`: not every old browser has it)
    signal: AbortSignal.timeout?.(20_000),
  }).then(
    (answer) => answer.ok,
    () => false,
  );
}

let current: Reporter | undefined;
let take: (() => HTMLCanvasElement) | undefined;

/** The page says how the picture of the game is drawn (main.ts). */
export function pictureFrom(draw: () => HTMLCanvasElement): void {
  take = draw;
}

/** The game as it looks now, small enough to send; taken in the same task as it is drawn, or the canvas is empty. */
export function snapshot(): string | undefined {
  const game = take?.();
  if (!game) return;
  const small = document.createElement('canvas');
  const scale = Math.min(1, 960 / game.width);
  small.width = Math.round(game.width * scale);
  small.height = Math.round(game.height * scale);
  small.getContext('2d')!.drawImage(game, 0, 0, small.width, small.height);
  // base64 is 4 characters for 3 bytes
  return [0.7, 0.5, 0.3]
    .map((quality) => small.toDataURL('image/jpeg', quality))
    .find((url) => url.length - url.indexOf(',') - 1 <= Math.floor(FAULT.picture / 3) * 4);
}

export function tellUs(text: string, level: number, picture?: string): Promise<boolean> {
  return current?.report(text, level, picture) ?? Promise.resolve(false);
}

function facts(): Facts {
  // the version of the city as this tab fetched it, not as the server names it by now
  const city = performance
    .getEntriesByType('resource')
    .map((entry) => /\/assets\/city\/(tas-[0-9a-f-]+)\//.exec(entry.name)?.[1])
    .find(Boolean);
  return {
    release: (typeof __RELEASE__ === 'string' ? __RELEASE__ : 'dev').slice(0, FAULT.release),
    city: (city ?? '?').slice(0, FAULT.city),
    tier: document.documentElement.dataset.tier ?? '?',
    device: deviceOf(
      navigator.userAgent,
      matchMedia('(pointer:coarse)').matches,
      Math.min(screen.width, screen.height),
    ).slice(0, FAULT.device),
  };
}

/** Starts listening; called before anything else, so that a game that does not start is told too. */
export function watchFaults(): Reporter {
  const reporter = createReporter(post, facts);
  current = reporter;
  addEventListener('error', (e) => reporter.fault(e.error ?? e.message, `at ${e.filename}:${e.lineno}:${e.colno}`));
  addEventListener('unhandledrejection', (e) => reporter.fault(e.reason));
  // what our own code catches and writes to the console (a feature that failed) is a fault too
  console.error = alsoTell(console.error.bind(console), reporter);
  // the canvas is told, not the window: heard on the way down
  addEventListener('webglcontextlost', () => reporter.fault(new Error('the graphics context was lost')), true);
  // the names of our own buttons, never their words or what is typed
  addEventListener(
    'click',
    (e) => {
      const button = (e.target as Element).closest?.('button');
      const name = button?.id || button?.dataset.lamp || (button?.hasAttribute('data-camera') ? 'camera' : '');
      if (name && /^[\w-]+$/.test(name)) reporter.step(name);
    },
    true,
  );
  addEventListener('online', () => reporter.step('online'));
  addEventListener('offline', () => reporter.step('offline'));
  addEventListener('visibilitychange', () => reporter.step(document.visibilityState));
  reporter.step('boot');
  return reporter;
}
