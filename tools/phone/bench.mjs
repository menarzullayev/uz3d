// Measures frames a second on the USB-connected Android phone and remembers the result.
//   node tools/phone/bench.mjs              build, fly bench.html, save to history.csv
//   node tools/phone/bench.mjs tier=low     extra query for the page
//   --drive    the real game instead: 20 seconds straight on, with the sharpness it settles at
//   --page=src/people/preview.html          any page of apps/web that sets window.ready and has measure(frames)
//   UZ3D_ROOT=<folder> measures another checkout of the repository
//   --weekly   only when the last plain measurement is a week old     --accept   this speed is the new normal
//   --no-save  measure only                                           --table    print the weekly table
// Exit 0 is fine, 1 is below the floor of the goal, 2 is slower than it used to be.
// It opens its own Chrome tab, touches no other, and removes the two adb port rules it made.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { append, judge, read, weekly } from './history.mjs';

const root = path.resolve(process.env.UZ3D_ROOT ?? path.join(import.meta.dirname, '../..'));
const web = path.join(root, 'apps/web');
const file = path.join(import.meta.dirname, 'history.csv');
const PORT = 4489; // its own: the dev server and the browser test of this team use 4480 and 4481
/** Drives the real game for 20 seconds and counts the frames the screen really got, second by second. */
const DRIVE = `(async () => {
  const d = window.uz3dDrive, stage = window.uz3d.stage, from = d.player.position.clone();
  const times = [], seconds = [];
  const ratio = () => +stage.renderer.getPixelRatio().toFixed(2);
  d.keys.add('w');
  const begun = performance.now();
  let last = begun, mark = begun, count = 0;
  await new Promise((done) => {
    const tick = () => {
      const t = performance.now();
      times.push(t - last);
      last = t;
      count++;
      if (t - mark >= 1000) {
        seconds.push([Math.round((count * 1000) / (t - mark)), ratio()]);
        mark = t;
        count = 0;
      }
      t - begun < 20000 ? requestAnimationFrame(tick) : done();
    };
    requestAnimationFrame(tick);
  });
  d.keys.delete('w');
  times.sort((a, b) => a - b);
  return {
    tier: stage.quality.tier,
    frames: 0,
    fps: +((times.length * 1000) / (last - begun)).toFixed(1),
    p95ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
    ...stage.counters(),
    pixelRatio: ratio(),
    metres: Math.round(d.player.position.distanceTo(from)),
    seconds,
  };
})()`;
/** What the measuring pages do not say about themselves. */
const ABOUT = `({
  screen: innerWidth + 'x' + innerHeight + '@' + devicePixelRatio,
  downloadMB: +(performance.getEntriesByType('resource').reduce((a, r) => a + r.encodedBodySize, 0) / 1e6).toFixed(1),
  visible: document.visibilityState === 'visible',
})`;
// A full screen held sideways, however the phone lies on the desk: the pixel count must not change between runs.
const SCREEN = { width: 800, height: 360, deviceScaleFactor: 2, mobile: true };
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const extra = args.filter((a) => !a.startsWith('--')).join('&');
const drive = flag('drive');
const page = args.find((a) => a.startsWith('--page='))?.slice('--page='.length);
// What was measured, as it is remembered: runs are compared only with runs of the same kind.
const query = [drive && 'drive', page && `page=${page}`, extra].filter(Boolean).join('&');
const history = read(file);

if (flag('table')) {
  console.log(weekly(history) || 'nothing measured yet');
  process.exit(0);
}
const plain = history.findLast((r) => r.query === '');
if (flag('weekly') && plain && Date.now() - Date.parse(plain.date) < 6.5 * 86_400_000) {
  console.log(`measured on ${plain.date.slice(0, 10)}, not due yet`);
  process.exit(0);
}

// Every step has a time limit: a frozen phone or a half-connected cable must not hang a nightly run.
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 30_000 }).trim();
const get = (url) => fetch(url, { signal: AbortSignal.timeout(10_000) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const temperature = () => Number(/temperature: (\d+)/.exec(adb('shell', 'dumpsys', 'battery'))[1]) / 10;
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
if (!adb('shell', 'dumpsys', 'power').includes('mWakefulness=Awake'))
  throw new Error('the phone screen is off: wake and unlock it, then run again');

// Named before the build: the checkout may move on while this run waits and measures. "+" marks uncommitted code.
const commit =
  git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', '--', 'apps', 'packages') ? '+' : '');
const { build, preview } = await import(pathToFileURL(createRequire(path.join(web, 'package.json')).resolve('vite')));
// Its own build folder: another build of apps/web would empty dist while this one is being served.
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-phone-'));
const options = {
  root: web,
  configFile: path.join(web, 'vite.config.ts'),
  logLevel: 'error',
  // Development pages are not part of the product build; the list is added to the one in vite.config.ts.
  build: { outDir, emptyOutDir: true, rollupOptions: { input: page ? [path.join(web, page)] : [] } },
};
await build(options);
// The port is the lock on the phone: whoever holds it is measuring, so wait for them, up to a quarter of an hour.
let server;
for (let i = 0; !server; i++)
  server = await preview({ ...options, preview: { port: PORT } }).catch(async (e) => {
    if (i === 90 || !e.message.includes('already in use')) throw e;
    if (i === 0) console.log('another measurement holds the phone: waiting for it');
    await sleep(10_000);
  });

const mark = `uz3d-${Date.now()}`; // in every address of the test tab; tabs without it are ignored
const rules = []; // only the adb rules this run has made
let devtools;
let socket;
let cleaned;
const tabs = async () => {
  const list = await get(`${devtools}/json/list`)
    .then((r) => r.json())
    .catch(() => []);
  return list.filter((t) => t.url.includes(mark));
};
const cleanup = () => {
  cleaned ??= (async () => {
    socket?.close();
    // Looked up again: Chrome may have opened the tab after we stopped waiting for it.
    if (devtools) for (const t of await tabs()) await get(`${devtools}/json/close/${t.id}`).catch(() => {});
    for (const rule of rules)
      try {
        adb(...rule);
      } catch {} // already gone, for example when the cable was pulled
    await server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  })();
  return cleaned;
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'])
  process.on(signal, () => cleanup().finally(() => process.exit(130)));

let result;
let device;
let before;
try {
  device = adb('shell', 'getprop', 'ro.product.model');
  before = temperature();
  // --no-rebind: a rule that is already there belongs to someone else and is neither taken over nor removed.
  adb('reverse', '--no-rebind', `tcp:${PORT}`, `tcp:${PORT}`);
  rules.push(['reverse', '--remove', `tcp:${PORT}`]);
  const local = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
  rules.push(['forward', '--remove', `tcp:${local}`]);
  devtools = `http://127.0.0.1:${local}`;

  // The tab opens on a small static file; the measured page is loaded once we can listen to it.
  const first = `http://localhost:${PORT}/basis/basis_transcoder.js?${mark}`;
  adb('shell', `am start -a android.intent.action.VIEW -d '${first}' com.android.chrome`);
  let tab;
  for (let i = 0; i < 40 && !tab; i++) {
    await sleep(500);
    tab = (await tabs())[0];
  }
  if (!tab) throw new Error('the test tab did not open: is Chrome on the phone past its first-run screens?');

  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('no connection to the test tab')), 10_000);
    socket.onopen = () => ok(clearTimeout(timer));
    socket.onerror = () => fail(new Error('no connection to the test tab'));
  });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  socket.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown')
      errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    waiting.get(d.id)?.(d.result);
    waiting.delete(d.id);
  };
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`the phone does not answer ${method}`)), 60_000);
      waiting.set(++id, (r) => {
        clearTimeout(timer);
        ok(r);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const value = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`the page failed: ${r.exceptionDetails.exception?.description}`);
    return r.result.value;
  };
  /** Waits until the expression is true. */
  const until = async (expression) => {
    const end = Date.now() + 180_000;
    for (;;) {
      await sleep(1000);
      if (errors.length) throw new Error(`the page failed: ${errors[0]}`);
      const v = await value(expression);
      if (v) return v;
      if (Date.now() > end) throw new Error('no result after three minutes');
    }
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true }); // every run loads everything, like a first visit
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', SCREEN);
  const address = drive ? '' : (page ?? 'bench.html');
  const opened = Date.now();
  await send('Page.navigate', {
    url: `http://localhost:${PORT}/${address}?mark=${mark}${drive ? '&debug' : ''}&${extra}`,
  });
  if (drive) {
    await until('!!window.uz3dDrive && document.getElementById("wait").hidden');
    const loadSeconds = +((Date.now() - opened) / 1000).toFixed(1);
    await sleep(3000); // the fine car model and the first pictures
    result = { loadSeconds, ...(await value(DRIVE)) };
  } else if (page) {
    await until('!!window.ready');
    const loadSeconds = +((Date.now() - opened) / 1000).toFixed(1);
    const m = await value('measure(240)');
    result = { ...m, loadSeconds, frames: 240, fps: +(1000 / m.ms).toFixed(1) };
  } else result = await until('window.result');
  if (errors.length) throw new Error(`the page failed: ${errors[0]}`);
  if (!(result.fps > 0)) throw new Error('the page gave no frame rate');
  result = { ...result, ...(await value(ABOUT)) };
  if (!result.visible) throw new Error('the tab was not on screen, so the numbers are worthless');
} finally {
  await cleanup();
}

const run = {
  date: new Date().toISOString(),
  commit,
  device,
  tempBefore: before,
  tempAfter: temperature(),
  query,
  accepted: flag('accept') ? 1 : 0,
  ...result,
};
// Read again: a run that was waited for may have added to it.
const { warnings, slower } = judge(read(file), run);
if (!flag('no-save')) append(file, run);
console.log(
  `${run.device}, ${run.tier}: ${run.fps} fps (95% of frames within ${run.p95ms} ms), ${run.calls} draw calls, ` +
    `${run.triangles} triangles, load ${run.loadSeconds} s, ${run.downloadMB} MB, ${run.tempBefore}→${run.tempAfter} °C`,
);
if (drive)
  console.log(
    `drove ${run.metres} m, pixel ratio at the end ${run.pixelRatio}; fps@ratio each second: ` +
      run.seconds.map(([fps, ratio]) => `${fps}@${ratio}`).join(' '),
  );
for (const w of warnings) console.error(`WARNING: ${w}`);
if (warnings.length && !flag('accept')) process.exitCode = slower ? 2 : 1;
