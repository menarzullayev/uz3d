// Builds the client, opens it in a headless browser and plays it: the pages load, the car drives, nothing fails.
//   pnpm --filter @uz3d/tests smoke
// Uses the generated sample assets; UZ3D_ASSETS=<folder> runs the same test on real ones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, type BrowserContextOptions, chromium, type Page } from 'playwright';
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
    writeSample(sample);
    process.env.UZ3D_ASSETS = sample;
  }
  const options = { root: web, configFile: path.join(web, 'vite.config.ts'), logLevel: 'error' as const };
  await build(options);
  server = await preview({ ...options, preview: { port: Number(process.env.UZ3D_SMOKE_PORT ?? 4481) } });
  base = server.resolvedUrls!.local[0];
  // Software WebGL everywhere, so a computer with a graphics card measures the same thing as the CI.
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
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
  page.on('pageerror', (e) => errors.push(`exception: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()} ${m.location().url}`);
  });
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(base + url);
  return { page, errors, close: () => context.close() };
}

/** Runs a check on a page; on any failure the message carries what the page itself complained about. */
async function on(name: string, url: string, options: BrowserContextOptions, check: (page: Page) => Promise<void>) {
  const { page, errors, close } = await open(url, options);
  try {
    await check(page);
    assert.deepEqual([...new Set(errors)].slice(0, 15), []);
  } catch (e) {
    // A new error, because the reporter prints the stack that was taken before any change of the message.
    if (!errors.length) throw e;
    const seen = [...new Set(errors)].slice(0, 15).join('\n'); // a broken frame repeats the same line forever
    throw new Error(`${(e as Error).message}\npage errors:\n${seen}`, { cause: e });
  } finally {
    await page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});
    await close();
  }
}

interface Game {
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

describe('smoke', { timeout: 180_000 }, () => {
  test('computer: the city loads, the car drives, turns and resets', () =>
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
        (yaw) => Math.abs((window as unknown as Game).uz3dDrive.player.yaw - yaw) > 0.15,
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
      await page.locator('#car').click();
      await page.waitForFunction((was) => document.getElementById('car')!.textContent !== was, name);
      await page.locator('#paint').click();
    }));

  test('highest quality: loads and drives', () =>
    on('high', '?tier=high&debug', {}, async (page) => {
      await started(page);
      await drives(
        page,
        () => page.keyboard.down('w'),
        () => page.keyboard.up('w'),
      );
    }));

  test('phone: the touch buttons drive', () =>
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
    }));

  test('garage and flight benchmark open', async () => {
    await on('garage', 'garage.html?k=cobalt', {}, async (page) => {
      await page.waitForFunction(() => document.title === 'Garaj' && 'garage' in window);
      await page.locator('#panel button[data-k="yutong"]').click();
    });
    await on('bench', 'bench.html?tier=low&n=20', {}, async (page) => {
      await page.waitForFunction(() => document.title === 'done', undefined, { timeout: 90_000 });
    });
  });

  // In the sample set the plate texture is uncompressed, so the transcoder is not fetched by the pages above.
  test('the texture transcoder is shipped with the build', async () => {
    for (const file of ['basis/basis_transcoder.js', 'basis/basis_transcoder.wasm']) {
      const r = await fetch(base + file);
      // A missing file comes back as the small index page, so the size tells them apart.
      assert.ok(r.ok && (await r.arrayBuffer()).byteLength > 10_000, `${file} is missing from the build`);
    }
  });
});
