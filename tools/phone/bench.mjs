// Measures the flight benchmark on the USB-connected Android phone and remembers the result.
//   node tools/phone/bench.mjs              build, measure, save to history.csv, warn (exit 1) when it is bad news
//   node tools/phone/bench.mjs tier=low     extra query for bench.html
//   --weekly   only when the last saved measurement is a week old      --accept   this speed is the new normal
//   --no-save  measure only                                           --table    print the weekly table
// It opens its own Chrome tab, touches no other, and removes the two adb port rules it made.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { append, judge, read, weekly } from './history.mjs';

const root = path.join(import.meta.dirname, '../..');
const web = path.join(root, 'apps/web');
const file = path.join(import.meta.dirname, 'history.csv');
const PORT = 4481;
// A full screen held sideways, however the phone lies on the desk: the pixel count must not change between runs.
const SCREEN = { width: 800, height: 360, deviceScaleFactor: 2, mobile: true };
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const query = args.filter((a) => !a.startsWith('--')).join('&');
const history = read(file);

if (flag('table')) {
  console.log(weekly(history) || 'nothing measured yet');
  process.exit(0);
}
if (flag('weekly') && history.length && Date.now() - Date.parse(history.at(-1).date) < 6.5 * 86_400_000) {
  console.log(`measured on ${history.at(-1).date.slice(0, 10)}, not due yet`);
  process.exit(0);
}

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const temperature = () => Number(/temperature: (\d+)/.exec(adb('shell', 'dumpsys', 'battery'))[1]) / 10;
if (!adb('shell', 'dumpsys', 'power').includes('mWakefulness=Awake'))
  throw new Error('the phone screen is off: wake and unlock it, then run again');

const { build, preview } = await import(pathToFileURL(createRequire(path.join(web, 'package.json')).resolve('vite')));
const options = { root: web, configFile: path.join(web, 'vite.config.ts'), logLevel: 'error' };
await build(options);
const server = await preview({ ...options, preview: { port: PORT } });

let devtools;
let tab;
let socket;
const cleanup = async () => {
  socket?.close();
  if (tab) await fetch(`${devtools}/json/close/${tab.id}`).catch(() => {});
  for (const rule of [
    ['reverse', '--remove', `tcp:${PORT}`],
    devtools && ['forward', '--remove', `tcp:${new URL(devtools).port}`],
  ])
    try {
      if (rule) adb(...rule);
    } catch {} // already gone, for example when the cable was pulled
  await server.close();
};
process.once('SIGINT', () => cleanup().finally(() => process.exit(130)));

let result;
let device;
let before;
try {
  device = adb('shell', 'getprop', 'ro.product.model');
  before = temperature();
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
  devtools = `http://127.0.0.1:${adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote')}`;

  // The tab opens on a small static file; the measured page is loaded once we can listen to it.
  const mark = `uz3d-${Date.now()}`;
  const page = `http://localhost:${PORT}/basis/basis_transcoder.js?${mark}`;
  adb('shell', `am start -a android.intent.action.VIEW -d '${page}' com.android.chrome`);
  for (let i = 0; i < 40 && !tab; i++) {
    await sleep(500);
    const list = await fetch(`${devtools}/json/list`)
      .then((r) => r.json())
      .catch(() => []);
    tab = list.find((t) => t.url.includes(mark)); // every other tab is ignored
  }
  if (!tab) throw new Error('the test tab did not open: is Chrome on the phone past its first-run screens?');

  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, fail) => {
    socket.onopen = ok;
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
  const value = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true }); // every run loads everything, like a first visit
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', SCREEN);
  await send('Page.navigate', { url: `http://localhost:${PORT}/bench.html?${query}` });
  const end = Date.now() + 180_000;
  while (!result) {
    await sleep(1000);
    if (errors.length) throw new Error(`the page failed: ${errors[0]}`);
    if (Date.now() > end) throw new Error('no result after three minutes');
    result = await value('window.result && { ...window.result, visible: document.visibilityState === "visible" }');
  }
  if (!result.visible) throw new Error('the tab was not on screen, so the numbers are worthless');
} finally {
  result &&= { ...result, tempAfter: temperature() };
  await cleanup();
}

const run = {
  date: new Date().toISOString(),
  commit:
    execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() +
    (execFileSync('git', ['status', '--porcelain', '--', 'apps', 'packages'], { cwd: root, encoding: 'utf8' })
      ? '+'
      : ''),
  device,
  tempBefore: before,
  ...result,
};
const { warnings: bad, ok } = judge(history, run);
run.ok = flag('accept') ? 1 : ok;
if (!flag('no-save')) append(file, run);
console.log(
  `${run.device}, ${run.tier}: ${run.fps} fps (95% of frames within ${run.p95ms} ms), ${run.calls} draw calls, ` +
    `${run.triangles} triangles, load ${run.loadSeconds} s, ${run.downloadMB} MB, ${run.tempBefore}→${run.tempAfter} °C`,
);
for (const w of bad) console.error(`WARNING: ${w}`);
process.exitCode = bad.length && !flag('accept') ? 1 : 0;
