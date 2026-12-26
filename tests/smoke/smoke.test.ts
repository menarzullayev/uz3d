// Builds the client, opens it in a headless browser and plays it: the pages load, the car drives, nothing fails.
//   pnpm --filter @uz3d/tests smoke
// Uses the generated sample assets; UZ3D_ASSETS=<folder> runs the same test on real ones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, type BrowserContextOptions, chromium, type Page, type Request } from 'playwright';
import { build, type PreviewServer, preview } from 'vite';
import { writeSample } from './sample.ts';

const web = path.join(import.meta.dirname, '../../apps/web');
const out = path.join(import.meta.dirname, '../out'); // screenshots, ignored by git
const sample = process.env.UZ3D_ASSETS ? undefined : fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-sample-'));
let server: PreviewServer;
let browser: Browser;
let base: string;

before(async () => {
  if (sample) {
    await writeSample(sample);
    process.env.UZ3D_ASSETS = sample;
  }
  const options = { root: web, configFile: path.join(web, 'vite.config.ts'), logLevel: 'error' as const };
  await build(options);
  server = await preview({ ...options, preview: { port: Number(process.env.UZ3D_SMOKE_PORT ?? 4481) } });
  base = server.resolvedUrls!.local[0];
  // Software WebGL everywhere, so a computer with a graphics card measures the same thing as the CI.
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (sample) fs.rmSync(sample, { recursive: true, force: true });
});

/** Opens a page and collects everything that goes wrong on it. */
async function open(url: string, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 }, ...options });
  const page = await context.newPage();
  const errors: string[] = [];
  const loading = new Set<Request>();
  page.on('request', (r) => loading.add(r));
  page.on('requestfinished', (r) => loading.delete(r));
  page.on('pageerror', (e) => errors.push(`exception: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()} ${m.location().url}`);
  });
  page.on('requestfailed', (r) => {
    loading.delete(r);
    errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
    // The preview server answers a missing file with the index page and status 200.
    else if (r.request().resourceType() !== 'document' && r.headers()['content-type']?.startsWith('text/html'))
      errors.push(`missing file: ${r.url()}`);
  });
  await page.goto(base + url);
  return { page, errors, loading, close: () => context.close() };
}

/** Waits for half a second without anything being loaded: a file asked for by the last click must count too. */
async function settle(page: Page, loading: Set<Request>) {
  const end = Date.now() + 30_000;
  for (let quiet = 0; quiet < 5; quiet = loading.size ? 0 : quiet + 1) {
    assert.ok(Date.now() < end, `still loading: ${[...loading].map((r) => r.url()).join(' ')}`);
    await page.waitForTimeout(100);
  }
}

/** Runs a check on a page; on any failure the message carries what the page itself complained about. */
async function on(name: string, url: string, options: BrowserContextOptions, check: (page: Page) => Promise<void>) {
  const { page, errors, loading, close } = await open(url, options);
  try {
    await check(page);
    await settle(page, loading);
    assert.deepEqual([...new Set(errors)].slice(0, 15), []);
  } catch (e) {
    // A new error, because the reporter prints the stack that was taken before any change of the message.
    await page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});
    if (!errors.length) throw e;
    const seen = [...new Set(errors)].slice(0, 15).join('\n'); // a broken frame repeats the same line forever
    throw new Error(`${(e as Error).message}\npage errors:\n${seen}`, { cause: e });
  } finally {
    await close();
  }
}

interface Game {
  renderer: { info: { render: { triangles: number } } };
  uz3d: { stage: { counters(): { calls: number; triangles: number } } };
  uz3dDrive: { player: { position: { x: number; z: number }; yaw: number; speed: number } };
}
const player = (page: Page) =>
  page.evaluate(() => {
    const { position, yaw, speed } = (window as unknown as Game).uz3dDrive.player;
    return { x: position.x, z: position.z, yaw, speed };
  });

async function started(page: Page) {
  // The loading screen disappears on success and shows a message on failure.
  await page.waitForFunction(
    () => {
      const wait = document.getElementById('wait')!;
      return wait.hidden || wait.textContent!.startsWith('Yuklab bo');
    },
    undefined,
    { timeout: 60_000 },
  );
  assert.ok(await page.locator('#wait').isHidden(), 'the game did not start');
  await page.waitForFunction(() => (window as unknown as Game).uz3d.stage.counters().triangles > 0);
}

/** Holds the accelerator until the car has really gone somewhere. */
async function drives(page: Page, press: () => Promise<void>, release: () => Promise<void>) {
  const from = await player(page);
  await press();
  await page.waitForFunction(
    ([x, z]) => {
      const p = (window as unknown as Game).uz3dDrive.player;
      return Math.hypot(p.position.x - x, p.position.z - z) > 8 && p.speed > 3;
    },
    [from.x, from.z],
    { timeout: 30_000 },
  );
  await release();
  assert.ok(Number(await page.locator('#kmh').textContent()) > 5, 'the speedometer stays at zero');
}

describe('smoke', () => {
  const limit = { timeout: 150_000 };
  test('computer: the city loads, the car drives, turns and resets', limit, () =>
    on('desktop', '?tier=low&debug', {}, async (page) => {
      await started(page);
      const { calls, triangles } = await page.evaluate(() => (window as unknown as Game).uz3d.stage.counters());
      assert.ok(calls > 3 && triangles > 500, `almost nothing is drawn: ${calls} calls, ${triangles} triangles`);
      const start = await player(page);
      await drives(
        page,
        () => page.keyboard.down('w'),
        async () => {},
      );
      await page.keyboard.down('a');
      await page.waitForFunction(
        // Left is a growing yaw; the difference is taken the short way round.
        (yaw) => {
          const turned = (window as unknown as Game).uz3dDrive.player.yaw - yaw;
          return Math.atan2(Math.sin(turned), Math.cos(turned)) > 0.15;
        },
        start.yaw,
        { timeout: 30_000 },
      );
      await page.keyboard.up('a');
      await page.keyboard.up('w');
      await page.keyboard.press('r');
      await page.waitForFunction(
        ([x, z]) => {
          const p = (window as unknown as Game).uz3dDrive.player.position;
          return Math.hypot(p.x - x, p.z - z) < 2;
        },
        [start.x, start.z],
      );
      const name = await page.locator('#car').textContent();
      // The new car must really be fetched, not only its name shown.
      const fine = page.waitForResponse(/\/assets\/cars\/hero-[a-z]+-[a-z0-9]+\.glb$/, { timeout: 30_000 });
      await page.locator('#car').click();
      await fine;
      await page.waitForFunction((was) => document.getElementById('car')!.textContent !== was, name);
      await page.locator('#paint').click();
    }),
  );

  test('highest quality: loads and drives', limit, () =>
    on('high', '?tier=high&debug', {}, async (page) => {
      await started(page);
      await drives(
        page,
        () => page.keyboard.down('w'),
        () => page.keyboard.up('w'),
      );
    }),
  );

  test('phone: the touch buttons drive', limit, () =>
    on('phone', '?debug', { hasTouch: true, isMobile: true, viewport: { width: 740, height: 360 } }, async (page) => {
      await started(page);
      const gas = page.locator('[data-key="w"]');
      const box = await gas.boundingBox();
      assert.ok(box, 'no accelerator button on a touch screen');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await drives(
        page,
        () => page.mouse.down(),
        () => page.mouse.up(),
      );
    }),
  );

  test('garage and flight benchmark open', limit, async () => {
    await on('garage', 'garage.html?k=cobalt', {}, async (page) => {
      await page.waitForFunction(() => 'garage' in window);
      const yutong = page.locator('#panel button[data-k="yutong"]');
      await yutong.click();
      assert.equal(await yutong.getAttribute('aria-pressed'), 'true');
      // The floor alone is 2 triangles: the cars must be there.
      await page.waitForFunction(
        () =>
          (window as unknown as { garage: { renderer: Game['renderer'] } }).garage.renderer.info.render.triangles > 100,
      );
    });
    await on('bench', 'bench.html?tier=low&n=20', {}, async (page) => {
      await page.waitForFunction(() => document.title === 'done', undefined, { timeout: 90_000 });
    });
  });
});
