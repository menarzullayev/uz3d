// Measures frames a second on the USB-connected Android phone and remembers the result.
//   node tools/phone/bench.mjs              build, fly bench.html, save to history.csv
//   node tools/phone/bench.mjs tier=low     extra query for the page
//   --drive    the real game instead: a minute on a street, straight and turning round, with the sharpness it settles at
//   --views    seven places of the flight, each drawn once everything it needs has arrived (`world=tiles`)
//   --page=src/people/preview.html          any page of apps/web that sets window.ready and has measure(frames)
//   UZ3D_ROOT=<folder> measures another checkout of the repository
//   --weekly   the flight, the minute's drive, a crowd and the tile city, each when its last one is a week old
//   --days=<n> with --weekly: how old is old enough (0.5 for every night)
//   --accept   this speed is the new normal
//   --no-save  measure only                                           --table    print the weekly table
//   --pair <folder> compares another checkout (old) with this one (new): old, new, old, new, and the difference
// A phone above 35 °C is waited for, up to five minutes.
// Exit 0 is fine, 1 is below the floor of the goal, 2 is slower than it used to be.
// It opens its own Chrome tab, touches no other, and removes the two adb port rules it made.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { append, cooled, judge, paired, read, weekly } from './history.mjs';

const root = path.resolve(process.env.UZ3D_ROOT ?? path.join(import.meta.dirname, '../..'));
const web = path.join(root, 'apps/web');
const file = path.join(import.meta.dirname, 'history.csv');
const PORT = 4489; // its own: the dev server and the browser test of this team use 4480 and 4481
/**
 * Drives the real game for a minute and counts the frames the screen really got, second by second. The course is the
 * stretch of street in front of the start: 120 m out, round, back, and round again, so that it is straight and turning.
 */
const DRIVE = `(async () => {
  const d = window.uz3dDrive, stage = window.uz3d.stage, start = d.player.position.clone();
  const times = [], seconds = [];
  const ratio = () => +stage.renderer.getPixelRatio().toFixed(2);
  const press = (key, on) => (on ? d.keys.add(key) : d.keys.delete(key));
  const ahead = [Math.sin(d.player.yaw), Math.cos(d.player.yaw)];
  const begun = performance.now();
  let last = begun, mark = begun, count = 0, way = 1, turns = 0, metres = 0, back = 0, stood = 0;
  let was = start.clone();
  await new Promise((done) => {
    const tick = () => {
      const t = performance.now();
      const dt = t - last;
      times.push(dt);
      last = t;
      count++;
      if (t - mark >= 1000) {
        seconds.push([Math.round((count * 1000) / (t - mark)), ratio()]);
        mark = t;
        count = 0;
      }
      const at = d.player.position, speed = Math.abs(d.player.speed);
      metres += Math.hypot(at.x - was.x, at.z - was.z);
      was = at.clone();
      const along = (at.x - start.x) * ahead[0] + (at.z - start.z) * ahead[1];
      if (way > 0 ? along > 120 : along < 0) {
        way = -way;
        turns++;
      }
      // Steer at a point of the line a little further on; left (a) makes the yaw grow.
      const aim = along + way * 14;
      const off = Math.atan2(start.x + ahead[0] * aim - at.x, start.z + ahead[1] * aim - at.z) - d.player.yaw;
      const turn = Math.atan2(Math.sin(off), Math.cos(off));
      // Against a kerb or a wall: back away with the wheel the other way, as a driver would.
      stood = speed < 0.5 && !back ? stood + dt : 0;
      if (stood > 1500) back = t + 1200;
      if (back && t > back) back = 0;
      press('w', !back && speed < 9);
      press('s', !!back);
      press('a', back ? turn < 0 : turn > 0.08);
      press('d', back ? turn > 0 : turn < -0.08);
      t - begun < 60000 ? requestAnimationFrame(tick) : done();
    };
    requestAnimationFrame(tick);
  });
  for (const key of ['w', 's', 'a', 'd']) d.keys.delete(key);
  times.sort((a, b) => a - b);
  return {
    tier: stage.quality.tier,
    frames: 0,
    fps: +((times.length * 1000) / (last - begun)).toFixed(1),
    p95ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
    ...stage.counters(),
    pixelRatio: ratio(),
    metres: Math.round(metres),
    turns,
    seconds,
  };
})()`;
/** The stops of the flight, eye and aim in metres; high enough to stay above the ground of the real city. */
const PLACES = [
  [
    [-620, 8, 30],
    [-400, 6, 20],
  ],
  [
    [-90, 8, 60],
    [60, 8, 0],
  ],
  [
    [120, 8, 140],
    [0, 6, 0],
  ],
  [
    [420, 60, 420],
    [0, 5, -60],
  ],
  [
    [700, 260, 900],
    [-100, 0, -200],
  ],
  [
    [-300, 90, 500],
    [-80, 10, -100],
  ],
  [
    [-160, 8, 120],
    [40, 6, -30],
  ],
];
const look = ([eye, aim]) =>
  `(() => { const c = window.uz3d.stage.camera; c.position.set(${eye}); c.lookAt(${aim}); })()`;
/** 30 frames of the view as it stands, each finished by the graphics card. */
const STILL = `(() => {
  const stage = window.uz3d.stage, ms = [];
  stage.sharpen(1); // the game lowers it by itself on a slow phone: each view is measured with the same pixels
  for (let i = 0; i < 30; i++) {
    const a = performance.now();
    stage.render();
    stage.finish();
    ms.push(performance.now() - a);
  }
  return { ms, ...stage.counters(), tier: stage.quality.tier };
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
// taken out first: its folder is not a query for the page
const pairAt = args.indexOf('--pair');
const old = pairAt < 0 ? undefined : args.splice(pairAt, 2)[1];
const flag = (name) => args.includes(`--${name}`);
const extra = args.filter((a) => !a.startsWith('--')).join('&');
const drive = flag('drive');
const views = flag('views');
const page = args.find((a) => a.startsWith('--page='))?.slice('--page='.length);
// What was measured, as it is remembered: runs are compared only with runs of the same kind.
const queryOf = (list) =>
  [
    list.includes('--drive') && 'drive60',
    list.includes('--views') && 'views',
    list.find((a) => a.startsWith('--page='))?.slice(2),
    list.filter((a) => !a.startsWith('--')).join('&'),
  ]
    .filter(Boolean)
    .join('&');
const query = queryOf(args);
const history = read(file);

if (pairAt >= 0) {
  if (!old || !fs.existsSync(path.join(old, 'apps/web')))
    throw new Error('--pair takes the folder of another checkout');
  const rest = args.filter((a) => a !== '--weekly' && a !== '--no-save');
  const report = paired((side) => {
    console.log(`--- ${side}`);
    // nothing is saved: these runs are for the comparison only
    const run = spawnSync(process.execPath, [import.meta.filename, ...rest, '--no-save'], {
      encoding: 'utf8',
      env: { ...process.env, UZ3D_ROOT: side === 'old' ? old : root },
      stdio: ['inherit', 'pipe', 'inherit'],
    });
    process.stdout.write(run.stdout ?? '');
    const found = /([\d.]+) fps \(95% of frames within ([\d.]+) ms\)/.exec(run.stdout);
    if (!found) throw new Error(`the ${side} run gave no numbers`);
    return { fps: Number(found[1]), p95ms: Number(found[2]) };
  });
  console.log(report);
  process.exit(0);
}
if (flag('table')) {
  console.log(weekly(history) || 'nothing measured yet');
  process.exit(0);
}
if (flag('weekly')) {
  const lines = [
    [],
    ['--drive', 'tier=low'],
    ['--page=src/people/preview.html', 'show=crowd', 'n=100', 'tier=low'],
    ['--views', 'world=tiles', 'tier=low'],
  ];
  // Each line is due by itself, so one that failed is measured again the next night.
  const days = Number(args.find((a) => a.startsWith('--days='))?.slice('--days='.length) ?? 6.5);
  const due = lines.filter(
    (line) => !history.some((r) => r.query === queryOf(line) && Date.now() - Date.parse(r.date) < days * 86_400_000),
  );
  if (!due.length) {
    console.log(`measured less than ${days} days ago, not due yet`);
    process.exit(0);
  }
  const kept = args.filter((a) => a === '--accept' || a === '--no-save');
  const codes = due.map((line) => {
    console.log(`--- ${line.join(' ') || 'flight'}`);
    return spawnSync(process.execPath, [import.meta.filename, ...line, ...kept], { stdio: 'inherit' }).status ?? 1;
  });
  // Below the floor (1, also a run that failed) is worse news than slower than usual (2).
  process.exit(codes.includes(1) ? 1 : Math.max(...codes));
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
    if (!e.message.includes('already in use')) throw e;
    if (i === 90) throw new Error(`another measurement is running: port ${PORT} stayed busy for 15 minutes`);
    if (i === 0) console.log('another measurement is running: waiting for it');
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
  // the port is held, so no other run warms the phone while this one waits
  before = await cooled(temperature, sleep, console.log);
  // --no-rebind: a rule that leads elsewhere belongs to someone else and is neither taken over nor removed. One of
  // exactly our shape is what a killed run left: we hold the port, so no other run is alive.
  const left = adb('reverse', '--list').includes(`tcp:${PORT} tcp:${PORT}`);
  try {
    adb('reverse', ...(left ? [] : ['--no-rebind']), `tcp:${PORT}`, `tcp:${PORT}`);
  } catch (e) {
    if (!String(e.stderr).includes('cannot rebind')) throw e;
    throw new Error(`another measurement is running, or something else holds tcp:${PORT} on the phone`);
  }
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
  const loading = new Map(); // requests on their way
  socket.onmessage = (m) => {
    const d = JSON.parse(m.data);
    // A worker's own script (blob:) is never reported as finished.
    if (d.method === 'Network.requestWillBeSent' && d.params.request.url.startsWith('http'))
      loading.set(d.params.requestId, d.params.request.url);
    if (d.method === 'Network.loadingFinished' || d.method === 'Network.loadingFailed')
      loading.delete(d.params.requestId);
    // A tile that did not arrive is only logged by the game, and the hole it leaves would read fast.
    if (views && d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error')
      errors.push(d.params.args.map((a) => a.description ?? a.value).join(' '));
    if (d.method === 'Runtime.exceptionThrown')
      errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    waiting.get(d.id)?.(d.result);
    waiting.delete(d.id);
  };
  const send = (method, params = {}, ms = 60_000) =>
    new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`the phone does not answer ${method}`)), ms);
      waiting.set(++id, (r) => {
        clearTimeout(timer);
        ok(r);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const value = async (expression, ms) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms);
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

  /** Waits until nothing has been on its way for a second and a half. */
  const quiet = async () => {
    const end = Date.now() + 120_000;
    for (let calm = 0; calm < 6; calm = loading.size ? 0 : calm + 1) {
      if (Date.now() > end)
        throw new Error(`the page never stops loading: ${[...loading.values()].slice(0, 5).join(' ')}`);
      await sleep(250);
    }
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true }); // every run loads everything, like a first visit
  await send('Page.bringToFront');
  // The list of fetched files stops at 250 by default, and the download size is counted from it.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(100000)' });
  await send('Emulation.setDeviceMetricsOverride', SCREEN);
  const address = drive || views ? '' : (page ?? 'bench.html');
  const opened = Date.now();
  await send('Page.navigate', {
    url: `http://localhost:${PORT}/${address}?mark=${mark}${drive || views ? '&debug' : ''}${views ? '&still' : ''}${drive && !/\bhour=/.test(extra) ? '&hour=10.5' : ''}&${extra}`,
  });
  if (views) {
    await until('!!window.uz3d && document.getElementById("wait").hidden');
    const loadSeconds = +((Date.now() - opened) / 1000).toFixed(1);
    const each = [];
    for (const place of PLACES) {
      await value(look(place));
      await sleep(500); // the game asks for what the new view needs a few times a second
      await quiet();
      each.push(await value(STILL));
    }
    const ms = each.flatMap((v) => v.ms).sort((a, b) => a - b);
    const rate = (list) => +((1000 * list.length) / list.reduce((a, b) => a + b, 0)).toFixed(1);
    result = {
      tier: each[0].tier,
      frames: ms.length,
      fps: rate(ms),
      p95ms: +ms[Math.floor(ms.length * 0.95)].toFixed(2),
      calls: Math.max(...each.map((v) => v.calls)),
      triangles: Math.max(...each.map((v) => v.triangles)),
      loadSeconds,
      places: each.map((v) => rate(v.ms)),
    };
  } else if (drive) {
    await until('!!window.uz3dDrive && document.getElementById("wait").hidden');
    const loadSeconds = +((Date.now() - opened) / 1000).toFixed(1);
    await sleep(3000); // the fine car model and the first pictures
    result = { loadSeconds, ...(await value(DRIVE, 150_000)) };
    // A minute covers 300 to 500 m; a car wedged against a wall draws one view, which reads fast.
    if (result.metres < 250) throw new Error(`the car got stuck: ${result.metres} m in a minute`);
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
if (views) console.log(`fps at each place: ${run.places.join(', ')}`);
if (drive)
  console.log(
    `drove ${run.metres} m with ${run.turns} turns, pixel ratio at the end ${run.pixelRatio}; fps@ratio each second: ` +
      run.seconds.map(([fps, ratio]) => `${fps}@${ratio}`).join(' '),
  );
for (const w of warnings) console.error(`WARNING: ${w}`);
if (warnings.length && !flag('accept')) process.exitCode = slower ? 2 : 1;
