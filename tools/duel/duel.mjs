// Pictures of the same places around Chorsu (views.json) at day, evening and night, with draw calls, triangles,
// frame rate and megabytes. See README.md.
//   python tools/gpu.py "duel" -- node tools/duel/duel.mjs [--branch <name> | --root <checkout>]
//     [--tier ultra] [--views a,b] [--hours day] [--traffic 200]
// With --traffic the checkout's game server runs too: cars and people, real time, one new page a picture. `--hud` takes
// instead the screen as a player sees it, controls and all (hud-pc.day, hud-pc.night, hud-wide.day, hud-tall.day) and
// the main menu (menu-pc.night, menu-tall.night).
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { open, serve } from '../../tests/smoke/harness.ts';
import { assetsDir, home } from '../home.mjs';
import { startGame } from './game.mjs';

const here = path.join(import.meta.dirname, '../..');
const { chromium, devices } = createRequire(path.join(here, 'tests/package.json'))('playwright');
const spec = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'views.json'), 'utf8'));

const { values: args } = parseArgs({
  options: {
    root: { type: 'string', default: here },
    branch: { type: 'string' },
    out: { type: 'string' },
    tier: { type: 'string', default: 'ultra' },
    views: { type: 'string' },
    hours: { type: 'string' },
    traffic: { type: 'string' },
    hud: { type: 'boolean', default: false },
  },
});
const pick = (asked, all) => {
  const names = asked ? asked.split(',') : all;
  const unknown = names.filter((n) => !all.includes(n));
  if (unknown.length) throw new Error(`unknown: ${unknown.join(', ')}. There are: ${all.join(', ')}`);
  return names;
};
const views = args.hud
  ? []
  : pick(
      args.views,
      spec.views.map((v) => v.id),
    ).map((id) => spec.views.find((v) => v.id === id));
const hours = pick(args.hours, Object.keys(spec.hours));
const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '').replace('T', '-');
const out = path.resolve(args.out ?? path.join(home(), 'sinovlar/duel', stamp));
fs.mkdirSync(out, { recursive: true });

// The real city, also for a checkout that does not stand inside the main folder.
process.env.UZ3D_ASSETS = assetsDir();
const [width, height] = spec.size;
// a server has its own weather: one field named holds the sky fair, as it is without a server
const address = (hour) =>
  `?debug&world=tiles&tier=${args.tier}&hour=${spec.hours[hour]}${args.traffic ? '&weather=rain:0' : ''}`;
/** A game server is not part of the pictures: the client says so in the console and goes on alone. */
const EXPECTED = /WebSocket|\/ws\b|ERR_CONNECTION/;

/** With a server the game runs by the true clock: its cars come by the network, which a held clock does not wait for. */
const pass = (page, ms) => (args.traffic ? page.waitForTimeout(ms) : page.clock.runFor(ms));

/** One frame a step: a long step would draw several, and walkers and cars would not stand in the same places twice. */
async function frames(page, settle, n) {
  for (let i = 0; i < n; i++) await pass(page, 16);
  await settle();
  for (let i = 0; i < 30; i++) await pass(page, 16);
}

const far = (page) =>
  page.evaluate(() => window.uz3d.stage.camera.position.distanceTo(window.uz3dDrive.player.position));

/** The streets and houses round a place arrive and are built over many frames: the first picture waits longer. */
async function warm(page, settle, view) {
  await page.locator('#wait').waitFor({ state: 'hidden', timeout: 180_000 });
  await page.evaluate((car) => window.uz3dDrive.place(car), view.car);
  await frames(page, settle, 150);
  await frames(page, settle, 90);
}

async function take(page, settle, view, file) {
  await page.evaluate((car) => {
    window.uz3dDrive.keys.clear();
    window.uz3dDrive.place(car);
  }, view.car);
  await frames(page, settle, 90);
  if (view.mode === 'cab') {
    // C steps through the cameras; the driver's eye is the one that sits in the car.
    for (let i = 0; i < 3 && (await far(page)) > 2; i++) {
      await page.keyboard.press('KeyC');
      await frames(page, settle, 30);
    }
    if ((await far(page)) > 2) throw new Error("the driver's view was not offered");
  }
  if (view.mode === 'walk') {
    await page.keyboard.press('KeyG');
    await frames(page, settle, 90);
    if (!(await page.evaluate(() => window.uz3dDrive.player.onFoot))) throw new Error('nobody got out of the car');
  }
  const shot = await page.evaluate(
    ({ eye, aim }) => {
      const { stage } = window.uz3d;
      if (eye) {
        const { physics, player } = window.uz3dDrive;
        // Heights are written above the ground, so that a rebuilt city does not bury a camera.
        const at = ([x, h, z]) => [x, (physics.ground(x, z)?.y ?? player.position.y) + h, z];
        stage.camera.position.set(...at(eye));
        stage.camera.lookAt(...at(aim));
        stage.camera.updateMatrixWorld();
        // the light's shadows and the lamps go by the height of the ground under the eye
        stage.floor = at([eye[0], 0, eye[2]])[1];
      }
      // Drawn and read in one go: the picture is the 3D scene alone, without the buttons and texts over it.
      stage.render();
      return { picture: stage.canvas.toDataURL('image/jpeg', 0.93), ...stage.counters() };
    },
    { eye: view.eye, aim: view.aim },
  );
  fs.writeFileSync(file, Buffer.from(shot.picture.split(',')[1], 'base64'));
  // Getting back into the car does not always work (a door against something); a new page always does.
  if (view.mode === 'walk' && !args.traffic) {
    await page.reload();
    await warm(page, settle, view);
  }
  if (view.mode === 'cab') await page.keyboard.press('KeyC');
  await frames(page, settle, 30);
  return { calls: shot.calls, triangles: shot.triangles };
}

/** Frames a second while the game runs by itself, with nothing holding the frame rate at the screen's. */
async function rate(at, hour, view, problems) {
  const { page, close } = await open(
    at,
    address(hour),
    { viewport: { width: 1920, height: 1080 } },
    EXPECTED,
    async () => {},
  );
  try {
    await page.locator('#wait').waitFor({ state: 'hidden', timeout: 180_000 });
    await page.evaluate((car) => window.uz3dDrive.place(car), view.car);
    await page.waitForTimeout(8000);
    return await page.evaluate(
      () =>
        new Promise((done) => {
          const times = [];
          const tick = (t) => {
            times.push(t);
            if (t - times[0] < 5000) return requestAnimationFrame(tick);
            done(Math.round(((times.length - 1) * 1000) / (t - times[0])));
          };
          requestAnimationFrame(tick);
        }),
    );
  } catch (e) {
    problems.push(`fps ${view.id}: ${e.message}`);
  } finally {
    await close();
  }
}

/** One picture of a game with a server: a page of its own that joins in the view's car, the first frame taken. */
async function joined(at, game, hour, view, file) {
  game.at(view.car);
  const { page, check, settle, close } = await open(at, address(hour), { viewport: { width, height } }, EXPECTED);
  try {
    let numbers;
    await check(async () => {
      await warm(page, settle, view);
      await page.waitForFunction(() => window.uz3d.use('link').state === 'in', undefined, { timeout: 60_000 });
      // the cars of the server come into the streets round the newcomer
      await page.waitForTimeout(10_000);
      const off = await page.evaluate(({ x, z }) => {
        const at = window.uz3dDrive.player.position;
        return Math.hypot(at.x - x, at.z - z);
      }, view.car);
      if (off > 5) throw new Error(`the server holds the car ${off.toFixed(0)} m from the view`);
      numbers = await take(page, settle, view, file);
    });
    return numbers;
  } finally {
    await close();
  }
}

/** The whole page, not only the drawing, on a computer and on a phone held both ways; the car of the first view. */
async function screens(at, game, out, problems) {
  // The windows have the shape of the pictures they stand beside: controls cut off a side would not be the screen.
  const computer = (width, height) => ({ viewport: { width, height } });
  const phone = (name, width, height) => ({ ...devices[name], viewport: { width, height } });
  // The language is that of the picture each one stands beside, or the words alone would say whose is whose.
  for (const [name, hour, lang, tier, window] of [
    ['hud-pc.day', 'day', 'ru', args.tier, computer(1038, 961)],
    ['hud-pc.night', 'night', 'uz', args.tier, computer(1280, 720)],
    ['hud-wide.day', 'day', 'ru', 'low', phone('Pixel 7 landscape', 852, 393)],
    ['hud-tall.day', 'day', 'uz', 'low', phone('Pixel 7', 393, 852)],
  ]) {
    const { car } = spec.views[0];
    game.at(car);
    const url = `${address(hour).replace(`tier=${args.tier}`, `tier=${tier}`)}&lang=${lang}`;
    const { page, check, settle, close } = await open(at, url, window, EXPECTED);
    try {
      await check(async () => {
        await warm(page, settle, { car });
        await page.waitForTimeout(10_000);
        await page.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 93 });
      });
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
    } finally {
      await close();
    }
    console.log(name);
  }
  // The main menu as a returning player has it, over the city and the car. A `debug` address would not open it.
  for (const [name, tier, window] of [
    ['menu-pc.night', args.tier, computer(1280, 720)],
    ['menu-tall.night', 'low', phone('Pixel 7', 390, 844)],
  ]) {
    game.at(spec.views[0].car);
    const url = `?world=tiles&tier=${tier}&hour=${spec.hours.night}&weather=rain:0&lang=uz`;
    const { page, check, close } = await open(at, url, window, EXPECTED, (page) =>
      page.addInitScript(() => localStorage.setItem('uz3d.paid', '1')),
    );
    try {
      await check(async () => {
        await page.locator('#front[open]').waitFor({ timeout: 180_000 });
        await page.locator('#wait').waitFor({ state: 'hidden', timeout: 180_000 });
        // the streets, the cars of the server and the greeting arrive behind the menu
        await page.waitForTimeout(20_000);
        await page.screenshot({ path: path.join(out, `${name}.jpg`), type: 'jpeg', quality: 93 });
      });
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
    } finally {
      await close();
    }
    console.log(name);
  }
}

/** Every picture and number of one checkout into `out`. */
async function draw(root, out) {
  fs.mkdirSync(out, { recursive: true });
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-duel-'));
  let web;
  let browser;
  let game;
  const report = { tier: args.tier, size: spec.size, views: {}, fps: {}, problems: [] };
  const started = performance.now();
  try {
    if (args.traffic) {
      game = await startGame(root, Number(args.traffic), args.hud);
      // the address is fixed when the client is built
      process.env.VITE_GAME_URL = game.url;
    }
    web = await serve(0, built, path.join(path.resolve(root), 'apps/web'));
    browser = await chromium.launch({
      args: [
        '--ignore-gpu-blocklist',
        '--enable-gpu',
        '--use-angle=d3d11',
        '--disable-frame-rate-limit',
        '--disable-gpu-vsync',
      ],
    });
    const total = views.length * hours.length;
    let done = 0;
    const say = (name) => {
      const spent = (performance.now() - started) / 1000;
      done++;
      console.log(
        `${done}/${total} (${((done * 100) / total).toFixed(0)}%) ${name} ${spent.toFixed(0)}s, ETA ${((spent / done) * (total - done)).toFixed(0)}s`,
      );
    };
    for (const hour of hours) {
      if (game) {
        for (const view of views) {
          const name = `${view.id}.${hour}`;
          const at = { browser, base: web.base, shot: path.join(out, `failed.${name}.png`) };
          try {
            report.views[name] = await joined(at, game, hour, view, path.join(out, `${name}.jpg`));
          } catch (e) {
            report.problems.push(`${name}: ${e.message}`);
          }
          say(name);
        }
        continue;
      }
      const at = { browser, base: web.base, shot: path.join(out, `failed.${hour}.png`) };
      let bytes = 0;
      const { page, check, settle, close } = await open(
        at,
        address(hour),
        { viewport: { width, height } },
        EXPECTED,
        async (page) => {
          await page.clock.install({ time: new Date('2027-05-19T08:00:00Z') });
          await page.clock.pauseAt(new Date('2027-05-19T08:00:01Z'));
          page.on('requestfinished', async (r) => {
            bytes += (await r.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize;
          });
        },
      );
      await check(async () => {
        await warm(page, settle, views[0]);
        // More streets arrive as frames go by. A fixed number of rounds: the walkers stand the same in every run, and
        // the megabytes are of everything round the first view, not of what had come by a certain moment.
        for (let i = 0; i < 8; i++) await frames(page, settle, 60);
        report.megabytes ??= Number((bytes / 1e6).toFixed(1));
        report.card ??= await page.evaluate(() => {
          const gl = window.uz3d.stage.renderer.getContext();
          const info = gl.getExtension('WEBGL_debug_renderer_info');
          return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
        });
        for (const view of views) {
          const name = `${view.id}.${hour}`;
          try {
            report.views[name] = await take(page, settle, view, path.join(out, `${name}.jpg`));
          } catch (e) {
            report.problems.push(`${name}: ${e.message}`);
            // What it left behind (another camera, somebody on foot) must not be in the next picture.
            await page.reload();
            await warm(page, settle, view);
          }
          say(name);
        }
      }).catch((e) => report.problems.push(`${hour}: ${e.message}`));
      await close();
    }
    if (args.hud)
      await screens({ browser, base: web.base, shot: path.join(out, 'failed.hud.png') }, game, out, report.problems);
    // Frame times are only true alone: they are not measured in the picture line, beside another job.
    const alone = !game && !process.env.UZ3D_LINE?.startsWith('surat');
    for (const view of views.filter((v) => alone && v.mode === 'drive')) {
      const at = { browser, base: web.base, shot: path.join(out, 'failed.fps.png') };
      report.fps[view.id] = await rate(at, hours[0], view, report.problems);
    }
  } catch (e) {
    report.problems.push(e.message);
    throw e;
  } finally {
    await browser?.close();
    await web?.close();
    await game?.stop();
    fs.rmSync(built, { recursive: true, force: true });
    fs.writeFileSync(
      path.join(out, args.hud ? 'report-hud.json' : 'report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
    );
  }
  console.log(out);
  console.log(JSON.stringify({ card: report.card, megabytes: report.megabytes, fps: report.fps }));
  for (const p of report.problems) console.log(`PROBLEM ${p.slice(0, 600)}`);
  if (Object.keys(report.views).length < views.length * hours.length || (args.hud && report.problems.length))
    process.exitCode = 1;
  return report;
}

/** Before and after side by side, as a page and as one long picture for a pull request. */
async function sheet(before, after) {
  const numbers = (r, name) => (r.views[name] ? `${r.views[name].calls} calls, ${r.views[name].triangles} tris` : '-');
  const cell = (side, name) =>
    `<td><img src="${side}/${name}.jpg" width="480" alt="${side}"><br>${numbers(side === 'before' ? before : after, name)}</td>`;
  const rows = hours.flatMap((hour) =>
    views.map(
      (v) =>
        `<tr><th>${v.id}<br>${hour}</th>${cell('before', `${v.id}.${hour}`)}${cell('after', `${v.id}.${hour}`)}</tr>`,
    ),
  );
  const fps = views
    .filter((v) => v.mode === 'drive')
    .map((v) => `${v.id}: ${before.fps[v.id] ?? '-'} → ${after.fps[v.id] ?? '-'} fps`);
  const file = path.join(out, 'sheet.html');
  fs.writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;background:#111;color:#eee">` +
      `<p>${args.branch}, tier ${args.tier}: ${before.megabytes} → ${after.megabytes} MB; ${fps.join('; ')}</p>` +
      `<table><tr><th></th><th>before</th><th>after</th></tr>${rows.join('')}</table>`,
  );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(out, 'sheet.jpg'), fullPage: true, quality: 80 });
  } finally {
    await browser.close();
  }
  console.log(file);
}

const git = (...a) => execFileSync('git', a, { cwd: here, encoding: 'utf8' }).trim();
if (args.hud && !args.traffic) throw new Error('--hud pictures are taken of a game with a server: add --traffic');
if (!args.branch) await draw(args.root, out);
else {
  const reports = [];
  // Before is where the branch left main, so that only its own change shows.
  for (const [side, ref] of [
    ['before', git('merge-base', 'origin/main', args.branch)],
    ['after', args.branch],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `uz3d-duel-${side}-`));
    git('worktree', 'add', '--detach', '--force', dir, ref);
    try {
      execSync('pnpm install --prefer-offline --frozen-lockfile', { cwd: dir, stdio: 'inherit' });
      reports.push(await draw(dir, path.join(out, side)));
    } finally {
      try {
        git('worktree', 'remove', '--force', dir);
      } catch (e) {
        console.log(`PROBLEM a temporary checkout stays at ${dir}: ${e.message}`);
      }
    }
  }
  await sheet(...reports);
}
