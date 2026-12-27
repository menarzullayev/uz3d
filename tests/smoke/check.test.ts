// The page a phone's owner opens (deploy/check): it loads the game, drives it by itself and sends what it measured.
//   part of `pnpm --filter @uz3d/tests smoke`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { alone } from '../../deploy/alone.ts';
import { launch, open, serve, shots, useAssets } from './harness.ts';

const repo = path.join(import.meta.dirname, '../..');

test('the check page drives the game and sends its numbers', { timeout: 240_000 }, async (t) => {
  const assets = useAssets();
  t.after(assets.remove);
  await assets.ready;
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-check-'));
  const web = await serve(0, dist);
  const browser = await launch();
  t.after(async () => {
    await browser.close();
    await web.close();
    fs.rmSync(dist, { recursive: true, force: true });
  });
  // as deploy/Dockerfile puts them into the web image
  alone(dist);
  fs.cpSync(path.join(repo, 'deploy/check'), path.join(dist, 'check'), { recursive: true });
  fs.cpSync(path.join(repo, 'tools/phone/drive.js'), path.join(dist, 'check/drive.js'));

  let sent: Record<string, unknown> | undefined;
  const at = { browser, base: web.base, shot: shots('check')('page') };
  const { page, check, close } = await open(at, 'check/?seconds=4&tier=low', {}, undefined, async (p) => {
    // the web server answers this one itself (deploy/Caddyfile)
    await p.route('**/check/report*', (route) => {
      sent = JSON.parse(new URL(route.request().url()).searchParams.get('d') as string);
      return route.fulfill({ status: 204 });
    });
  });
  await check(async () => {
    await page
      .getByRole('status')
      .filter({ hasText: /Tayyor|bo‘lmadi/ })
      .waitFor({ timeout: 200_000 });
    assert.equal(sent?.error, undefined);
    assert.ok((sent?.fps as number) > 0 && (sent?.metres as number) > 0, JSON.stringify(sent));
    assert.equal(sent?.tier, 'low');
    // the drive is as long as the address asks, not the phone tool's minute
    assert.ok((sent?.drivenSeconds as number) <= 8, JSON.stringify(sent));
    // the game it drove keeps nothing in this browser: not the player whose phone it is
    const seen = await page.evaluate(() => {
      (document.getElementById('game') as HTMLIFrameElement).contentWindow!.localStorage.setItem('probe', '1');
      return localStorage.getItem('probe');
    });
    assert.equal(seen, null);
  });
  await close();
});
