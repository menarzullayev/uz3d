// What every browser test needs: assets, the built client on a local port, a browser, and pages whose failures count.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Browser, type BrowserContextOptions, chromium, type Page, type Request } from 'playwright';
import { build, preview } from 'vite';
import { writeSample } from './sample.ts';

const web = path.join(import.meta.dirname, '../../apps/web');

/** The generated sample assets, unless UZ3D_ASSETS names real ones. */
export function useAssets() {
  if (process.env.UZ3D_ASSETS) return { ready: Promise.resolve(), remove: () => {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-sample-'));
  process.env.UZ3D_ASSETS = dir;
  return { ready: writeSample(dir), remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** An empty folder for the screenshots of one test file, ignored by git. */
export function shots(name: string) {
  const dir = path.join(import.meta.dirname, '../out', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return (file: string) => path.join(dir, `${file}.png`);
}

export async function serve(port: number, outDir?: string, root = web) {
  const options = {
    root,
    configFile: path.join(root, 'vite.config.ts'),
    logLevel: 'error' as const,
    build: outDir ? { outDir, emptyOutDir: true } : {},
  };
  await build(options);
  const server = await preview({ ...options, preview: { port } });
  return { base: server.resolvedUrls!.local[0], close: () => server.close() };
}

/** Software WebGL everywhere, so a computer with a graphics card measures the same thing as the CI. */
export const launch = () => chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });

export interface Where {
  browser: Browser;
  base: string;
  /** Where the screenshot goes when the check fails. */
  shot: string;
}

/** Opens a page and collects everything that goes wrong on it. Console errors matching `expected` do not count. */
export async function open(
  at: Where,
  url: string,
  options: BrowserContextOptions = {},
  expected?: Pick<RegExp, 'test'>,
  /** Runs before the page is loaded. */
  prepare?: (page: Page) => Promise<void>,
) {
  const context = await at.browser.newContext({ viewport: { width: 640, height: 360 }, ...options });
  const page = await context.newPage();
  const errors: string[] = [];
  const loading = new Set<Request>();
  page.on('request', (r) => loading.add(r));
  page.on('requestfinished', (r) => loading.delete(r));
  page.on('pageerror', (e) => errors.push(`exception: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !expected?.test(m.text())) errors.push(`console: ${m.text()} ${m.location().url}`);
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
  await prepare?.(page);
  // The stand-in assets hold only the small flat city. UZ3D_WORLD=tiles draws the city of the assets folder instead.
  const address = new URL(at.base + url);
  if (!address.searchParams.has('world')) address.searchParams.set('world', process.env.UZ3D_WORLD ?? 'prototype');
  await page.goto(address.href);

  /** Waits for half a second without anything being loaded: a file asked for by the last click must count too. */
  const settle = async () => {
    const end = Date.now() + 30_000;
    for (let quiet = 0; quiet < 5; quiet = loading.size ? 0 : quiet + 1) {
      assert.ok(Date.now() < end, `still loading: ${[...loading].map((r) => r.url()).join(' ')}`);
      await page.waitForTimeout(100);
    }
  };
  /** Runs a check; on any failure the message carries what the page itself complained about. */
  const check = async (body: () => Promise<void>) => {
    try {
      await body();
      await settle();
      assert.deepEqual([...new Set(errors)].slice(0, 15), []);
    } catch (e) {
      await page.screenshot({ path: at.shot }).catch(() => {});
      if (!errors.length) throw e;
      const seen = [...new Set(errors)].slice(0, 15).join('\n'); // a broken frame repeats the same line forever
      // A new error, because the reporter prints the stack that was taken before any change of the message.
      throw new Error(`${(e as Error).message}\npage errors:\n${seen}`, { cause: e });
    }
  };
  return { page, check, settle, close: () => context.close() };
}

/** One page, one check. */
export async function on(at: Where, url: string, options: BrowserContextOptions, body: (page: Page) => Promise<void>) {
  const { page, check, close } = await open(at, url, options);
  try {
    await check(() => body(page));
  } finally {
    await close();
  }
}

export interface Game {
  renderer: { info: { render: { triangles: number } } };
  uz3d: {
    stage: {
      counters(): { calls: number; triangles: number };
      camera: {
        position: { set(x: number, y: number, z: number): void };
        lookAt(x: number, y: number, z: number): void;
      };
    };
    use(name: 'link'): { state: string; id?: number; others(): readonly { id: number; x: number; z: number }[] };
  };
  uz3dDrive: { player: { position: { x: number; z: number }; yaw: number; speed: number } };
}
export const player = (page: Page) =>
  page.evaluate(() => {
    const { position, yaw, speed } = (window as unknown as Game).uz3dDrive.player;
    return { x: position.x, z: position.z, yaw, speed };
  });

export async function started(page: Page) {
  // The loading screen disappears on success and shows a message on failure.
  await page.waitForFunction(
    () => {
      const wait = document.getElementById('wait')!;
      return wait.hidden || wait.textContent === wait.dataset.failed;
    },
    undefined,
    { timeout: 60_000 },
  );
  assert.ok(await page.locator('#wait').isHidden(), 'the game did not start');
  await page.waitForFunction(() => (window as unknown as Game).uz3d.stage.counters().triangles > 0);
}

/** Holds the accelerator until the car has really gone somewhere. */
export async function drives(page: Page, press: () => Promise<void>, release: () => Promise<void>) {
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
