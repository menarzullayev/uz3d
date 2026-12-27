// Builds the client, opens it in a headless browser and plays it: the pages load, the car drives, nothing fails.
//   pnpm --filter @uz3d/tests smoke
// Uses the generated sample assets; UZ3D_ASSETS=<folder> runs the same test on real ones, on its flat city unless
// UZ3D_WORLD=tiles names the real one.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Browser } from 'playwright';
import { drives, type Game, launch, on, player, serve, shots, started, useAssets } from './harness.ts';

const assets = useAssets();
const out = shots(process.env.UZ3D_WORLD ? `smoke-${process.env.UZ3D_WORLD}` : 'smoke');
let web: Awaited<ReturnType<typeof serve>>;
let browser: Browser;

before(async () => {
  await assets.ready;
  web = await serve(Number(process.env.UZ3D_SMOKE_PORT ?? 0)); // 0: any free one, so two checkouts can test at once
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await web?.close();
  assets.remove();
});

const at = (name: string) => ({ browser, base: web.base, shot: out(name) });

describe('smoke', () => {
  const limit = { timeout: 150_000 };
  test('computer: the city loads, the car drives, turns and resets', limit, () =>
    on(at('desktop'), '?tier=low&debug', {}, async (page) => {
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
      // as a player would: a button that is not on the screen is pressed from the menu
      const press = async (id: string) => {
        if (await page.locator(`#${id}`).isVisible()) return page.locator(`#${id}`).click();
        await page.locator('#menu').click();
        await page.locator(`[data-for="${id}"]`).click();
      };
      await press('car');
      await fine;
      await page.waitForFunction((was) => document.getElementById('car')!.textContent !== was, name);
      await press('paint');
    }),
  );

  test('highest quality: loads and drives', limit, () =>
    on(at('high'), '?tier=high&debug', {}, async (page) => {
      await started(page);
      await drives(
        page,
        () => page.keyboard.down('w'),
        () => page.keyboard.up('w'),
      );
    }),
  );

  test('phone: the touch buttons drive', limit, () =>
    on(
      at('phone'),
      '?debug',
      { hasTouch: true, isMobile: true, viewport: { width: 740, height: 360 } },
      async (page) => {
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
      },
    ),
  );

  test('garage and flight benchmark open', limit, async () => {
    await on(at('garage'), 'garage.html?k=cobalt', {}, async (page) => {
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
    await on(at('bench'), 'bench.html?tier=low&n=20', {}, async (page) => {
      await page.waitForFunction(() => document.title === 'done', undefined, { timeout: 90_000 });
    });
  });
});
