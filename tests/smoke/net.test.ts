// Two browsers and the real game server: they see each other move, survive its death and find it again.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, test } from 'node:test';
import type { Browser, Page } from 'playwright';
import { drives, type Game, launch, open, player, serve, shots, started, useAssets } from './harness.ts';

const main = path.join(import.meta.dirname, '../../apps/game/src/main.ts');
const assets = useAssets();
const out = shots('net');
const build = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-net-'));
let game: ChildProcess;
let port = 0; // chosen by the system on the first start, the same one afterwards
let web: Awaited<ReturnType<typeof serve>>;
let browser: Browser;

/** The server as it is shipped, with every feature it finds. Resolves when it listens. */
function startGame() {
  game = spawn(process.execPath, [main], { env: { ...process.env, GAME_PORT: String(port) } });
  return new Promise<void>((ok, fail) => {
    let said = '';
    game.stderr!.on('data', (d) => (said += d));
    game.once('exit', (code) => fail(new Error(`the game server ended with ${code}: ${said}`)));
    createInterface(game.stdout!).on('line', (line) => {
      const at = /game server on port (\d+)/.exec(line);
      if (at) ok(void (port = Number(at[1])));
    });
  });
}
async function stopGame() {
  if (!game || game.exitCode !== null || game.signalCode) return;
  const gone = new Promise((ok) => game.once('exit', ok));
  game.kill('SIGKILL'); // a crash, not a tidy goodbye
  await gone;
}

before(async () => {
  await assets.ready;
  await startGame();
  // The address is fixed when the client is built, so this build is not the one the other tests play.
  process.env.VITE_GAME_URL = `ws://127.0.0.1:${port}/ws`;
  web = await serve(Number(process.env.UZ3D_NET_PORT ?? 4482), build);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await web?.close();
  await stopGame();
  assets.remove();
  fs.rmSync(build, { recursive: true, force: true });
});

const link = (page: Page) =>
  page.evaluate(() => {
    const l = (window as unknown as Game).uz3d.use('link');
    return { state: l.state, id: l.id, others: l.others().map(({ id, x, z }) => ({ id, x, z })) };
  });

/** Waits until both are on the server and each has the other in sight. */
async function meet(a: Page, b: Page) {
  for (const page of [a, b])
    await page.waitForFunction(() => (window as unknown as Game).uz3d.use('link').state === 'in', undefined, {
      timeout: 45_000,
    });
  const [first, second] = [await link(a), await link(b)];
  for (const [page, other] of [
    [a, second.id],
    [b, first.id],
  ] as const)
    await page.waitForFunction(
      (id) =>
        (window as unknown as Game).uz3d
          .use('link')
          .others()
          .some((o) => o.id === id),
      other,
    );
  return first.id!;
}

/** A drives; B must see A go, and see A where A really is. */
async function followed(a: Page, b: Page, id: number) {
  const seen = async () => (await link(b)).others.find((o) => o.id === id)!;
  const from = await seen();
  await drives(
    a,
    () => a.keyboard.down('w'),
    async () => {
      await a.keyboard.up('w');
      await a.keyboard.down(' ');
    },
  );
  await a.waitForFunction(() => Math.abs((window as unknown as Game).uz3dDrive.player.speed) < 0.5);
  await a.keyboard.up(' ');
  const real = await player(a);
  await b.waitForFunction(
    ([id, x, z]) => {
      const o = (window as unknown as Game).uz3d
        .use('link')
        .others()
        .find((o) => o.id === id);
      return !!o && Math.hypot(o.x - x, o.z - z) < 2;
    },
    [id, real.x, real.z],
  );
  const to = await seen();
  assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 5, 'the other player did not move on the screen');
}

describe('network', () => {
  test('two players see each other; the pages live on without the server and return to it', {
    timeout: 150_000,
  }, async () => {
    // Once the server is dead the browser complains about every attempt to reach it, as it should.
    const unreachable = /WebSocket connection to .* failed/;
    const pages: Awaited<ReturnType<typeof open>>[] = [];
    for (const name of ['first', 'second'])
      pages.push(await open({ browser, base: web.base, shot: out(name) }, '?tier=low&debug', {}, unreachable));
    const [a, b] = pages;
    await a.check(() =>
      b.check(async () => {
        await started(a.page);
        await started(b.page);
        await followed(a.page, b.page, await meet(a.page, b.page));

        await stopGame();
        for (const { page } of pages)
          await page.waitForFunction(() => {
            const l = (window as unknown as Game).uz3d.use('link');
            return l.state !== 'in' && l.others().length === 0;
          });
        await drives(
          a.page,
          () => a.page.keyboard.down('w'),
          () => a.page.keyboard.up('w'),
        );

        await startGame();
        await followed(a.page, b.page, await meet(a.page, b.page));
      }),
    );
    for (const p of pages) await p.close();
  });
});
