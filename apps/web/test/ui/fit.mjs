// Every screen and window of the game on a small phone, upright (320x568, 360x640) and sideways (640x360), in three languages:
// no button under 44 px, nothing over another, nothing cut off. A browser, the servers and a throwaway database, so it
// is run by hand, about ten minutes:
//   pnpm --filter @uz3d/api build
//   node db/with-db.mjs node apps/web/test/ui/fit.mjs [folder for the pictures]
// A line per screen; the exit code says whether all are clean.
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '../../../../tests/node_modules/playwright/index.mjs';

const shots = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'fit-'));
const PAGE = 'http://localhost:4470';
const API = 'http://127.0.0.1:4571';
const keys = generateKeyPairSync('ed25519');
const env = {
  ...process.env,
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  TICKET_PRIVATE_KEY: keys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  TICKET_PUBLIC_KEY: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  API_PORT: '4571',
  API_HOST: '127.0.0.1',
  API_CORS_ORIGINS: PAGE,
  VITE_API_URL: API,
  GAME_PORT: '4570',
  VITE_GAME_URL: 'ws://127.0.0.1:4570/ws',
};
// another copy's servers would be checked in place of this one's, and pass for it
for (const url of [`${API}/health`, 'http://127.0.0.1:4570/health', PAGE])
  if (
    await fetch(url).then(
      () => true,
      () => false,
    )
  )
    throw new Error(`${url} is already served: stop that one first`);
const api = spawn(process.execPath, ['apps/api/dist/main.js'], { env, stdio: 'ignore' });
const game = spawn(process.execPath, ['apps/game/src/main.ts'], { env, stdio: 'ignore' });
const site = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '4470', '--strictPort'], {
  env,
  cwd: 'apps/web',
  stdio: 'ignore',
});
const up = async (url) => {
  for (let i = 0; i < 360; i++) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not answer`);
};

const { translate } = await import('../../../../packages/i18n/src/index.ts');
// what is wrong with what is on the screen now: small for a finger, covered, over another, cut off
const audit = () => {
  const vw = innerWidth,
    vh = innerHeight;
  const dialog = [...document.querySelectorAll('dialog[open]')].pop();
  const scope = dialog ?? document.body;
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  };
  const name = (e) =>
    e.id
      ? `#${e.id}`
      : (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 28) ||
        e.tagName;
  // the part of the screen an element can be seen in: inside every box that scrolls or clips it
  const room = (e) => {
    const box = { left: 0, top: 0, right: vw, bottom: vh };
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const r = p.getBoundingClientRect();
      Object.assign(box, {
        left: Math.max(box.left, r.left),
        top: Math.max(box.top, r.top),
        right: Math.min(box.right, r.right),
        bottom: Math.min(box.bottom, r.bottom),
      });
    }
    return box;
  };
  const out = [];
  for (const e of scope.querySelectorAll('button, a[href], input, select, textarea, summary')) {
    if (!shown(e) || (e.matches('[type=checkbox], [type=radio]') && e.closest('label'))) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 43.5 || r.height < 43.5)
      out.push(`small "${name(e)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    const box = room(e);
    const x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    if (x > box.left && x < box.right && y > box.top && y < box.bottom) {
      const hit = document.elementFromPoint(x, y);
      if (hit && !e.contains(hit) && !hit.contains(e) && !hit.closest('label')?.contains(e))
        out.push(`covered "${name(e)}" by "${name(hit)}"`);
    }
    if (r.left < -0.5 || r.right > vw + 0.5) out.push(`off the side "${name(e)}"`);
  }
  for (const e of scope.querySelectorAll('*')) {
    if (!shown(e) || !e.textContent.trim()) continue;
    const s = getComputedStyle(e);
    if (
      (s.overflowX === 'hidden' || s.textOverflow === 'ellipsis') &&
      e.scrollWidth > e.clientWidth + 1 &&
      e.clientWidth > 1
    )
      out.push(`cut "${name(e)}" ${e.scrollWidth}>${e.clientWidth}`);
    else if (!e.children.length) {
      const r = e.getBoundingClientRect();
      if (r.right > vw + 0.5 || r.left < -0.5) out.push(`text off the side "${name(e)}"`);
    }
  }
  if (!dialog) {
    const areas = [
      '#top button',
      '#play',
      '#album',
      '#map',
      '#speed',
      '#limit',
      '#street',
      '#bar button',
      '#ring',
      '#chat-log p',
      '#chat-form',
      '#help',
      '#hint',
      '#renewed',
    ].flatMap((s) =>
      [...document.querySelectorAll(s)]
        .filter((e) => shown(e) && e.textContent !== undefined)
        .map((e) => [s === '#top button' || s === '#bar button' ? name(e) : s, e]),
    );
    for (let i = 0; i < areas.length; i++)
      for (let j = i + 1; j < areas.length; j++) {
        const [a, ea] = areas[i],
          [b, eb] = areas[j];
        if (ea.contains(eb) || eb.contains(ea)) continue;
        // the album is a window the player opens: it lies over the street and what stands on it
        if (a === '#album' || b === '#album') continue;
        // on touch the street's name lies on the map's lower edge, by design
        if (a === '#map' && b === '#street' && matchMedia('(pointer: coarse)').matches) continue;
        const p = ea.getBoundingClientRect(),
          q = eb.getBoundingClientRect();
        const w = Math.min(p.right, q.right) - Math.max(p.left, q.left),
          h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        if (w > 1 && h > 1) out.push(`over "${a}" and "${b}" ${Math.round(w)}x${Math.round(h)}`);
      }
  }
  const ink = document.createElement('canvas').getContext('2d');
  for (const e of scope.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!shown(e)) continue;
    const s = getComputedStyle(e);
    ink.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const wide = ink.measureText(e.placeholder).width,
      has = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    if (wide > has + 1) out.push(`cut placeholder "${e.placeholder}" ${Math.round(wide)}>${Math.round(has)}`);
  }
  return [...new Set(out)];
};
let browser;
let wrong = 0;
const tell = (line, bad) => {
  wrong += bad ? 1 : 0;
  console.log(line);
};
try {
  await up(`${API}/health`);
  await up('http://127.0.0.1:4570/health');
  await up(PAGE);
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const errors = [];
  for (const [w, h] of [
    [320, 568],
    [360, 640],
    [640, 360],
  ].filter(([w]) => !process.env.FIT_WIDTH || process.env.FIT_WIDTH.split(',').includes(String(w)))) {
    for (const lang of (process.env.FIT_LANG ?? 'ru,uz,en').split(',')) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      const t = (key) => translate(lang, key).replace(/ \([A-Z]\)/g, '');
      const see = async (screen) => {
        await page.waitForTimeout(900);
        const found = await page.evaluate(audit);
        tell(`${w}x${h} ${lang} ${screen}: ${found.length ? found.join(' | ') : 'ok'}`, found.length);
        await page.screenshot({ path: `${shots}/fit-${w}-${lang}-${screen}.jpg`, type: 'jpeg', quality: 60 });
      };
      const gone = () =>
        page.waitForFunction(
          () => !document.querySelector('dialog.uz-sheet') && !document.querySelector('dialog[open]'),
          undefined,
          { timeout: 30000 },
        );
      const close = async () => {
        await page.keyboard.press('Escape');
        await gone();
      };
      const fromMenu = async (screen, pick) => {
        try {
          await page.locator('#menu').tap();
          await pick().tap({ timeout: 15000 });
          // that this screen did open, and not the driving screen or the menu still standing
          const opened = screen === 'chat' ? '#chat-form:not([hidden])' : 'dialog[open]:not(:has(.uz-actions))';
          await page.locator(opened).waitFor({ timeout: 30000 });
          await page.waitForTimeout(1200);
          await see(screen);
        } catch (e) {
          tell(`${w}x${h} ${lang} ${screen}: NOT REACHED ${e.message.split('\n')[0]}`, true);
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(800);
        if (await page.evaluate(() => !!document.querySelector('dialog[open]'))) await page.keyboard.press('Escape');
        await gone().catch(() => {});
      };
      try {
        await page.goto(`${PAGE}/?lang=${lang}&debug`, { timeout: 180000 });
        await page.locator('#wait').waitFor({ state: 'hidden', timeout: 240000 });
        await page.waitForTimeout(8000);
        await see('drive');
        await page.evaluate((said) => (document.getElementById('renewed').textContent = said), t('city.renewed'));
        await see('renewed');
        await page.evaluate(() => (document.getElementById('renewed').textContent = ''));
        await page.keyboard.press('b');
        await page.locator('#album h2').waitFor({ timeout: 30000 });
        await see('album');
        await page.locator('#album .shut').tap({ timeout: 15000 });
        await page.locator('#album').waitFor({ state: 'hidden', timeout: 15000 });
        // Escape shuts it too, and does not open the menu with the same press
        await page.keyboard.press('b');
        await page.locator('#album h2').waitFor({ timeout: 30000 });
        await page.keyboard.press('Escape');
        await page.locator('#album').waitFor({ state: 'hidden', timeout: 15000 });
        if (await page.locator('dialog[open]').count()) throw new Error('Escape on the album opened a window too');
        await page.locator('#album').waitFor({ state: 'hidden' });
        await page.locator('#menu').tap();
        await page.locator('dialog[open] .uz-actions').first().waitFor();
        await see('menu');
        await close();
        await page.locator('#map-open').tap();
        await page.locator('dialog[open]').waitFor();
        await see('map');
        await close();
        await fromMenu('phone', () => page.locator('[data-for="phone"]'));
        await fromMenu('account', () => page.locator('dialog[open] button', { hasText: t('account.title') }));
        await fromMenu('near', () => page.locator('dialog[open] button', { hasText: t('near.title') }));
        await fromMenu('feedback', () => page.locator('dialog[open] button', { hasText: t('feedback.title') }));
        await fromMenu('chat', () => page.locator('[data-for="chat-open"]'));
        // a first job, so that the card with an offer and a running job are seen too
        const me = await page.evaluate(() => ({
          x: window.uz3dDrive.player.position.x,
          z: window.uz3dDrive.player.position.z,
          yaw: window.uz3dDrive.player.yaw,
        }));
        for (let m = 5; m <= 75; m += 5) {
          await page.evaluate(
            ([x, z, yaw]) => window.uz3dDrive.place({ x, z, yaw }),
            [me.x + Math.sin(me.yaw) * m, me.z + Math.cos(me.yaw) * m, me.yaw],
          );
          await page.waitForTimeout(400);
        }
        // the city may have begun the first job by itself: seen as it is, and given up, so that an offer can be asked for
        const running = page.locator('#play button', { hasText: t('play.taxi.cancel') }).filter({ visible: true });
        if (await running.count()) {
          await see('tour');
          await running.first().tap();
        }
        await page
          .locator('#play button', { hasText: t('play.taxi.ask') })
          .filter({ visible: true })
          .first()
          .tap({ timeout: 30000 });
        await page
          .locator('#play button', { hasText: t('play.taxi.accept') })
          .filter({ visible: true })
          .first()
          .waitFor({ timeout: 30000 });
        await see('offer');
        await page
          .locator('#play button', { hasText: t('play.taxi.accept') })
          .filter({ visible: true })
          .first()
          .tap();
        await page
          .locator('#play button', { hasText: t('play.taxi.cancel') })
          .filter({ visible: true })
          .first()
          .waitFor({ timeout: 30000 });
        await page.waitForTimeout(2500);
        await see('job');
        await page.locator('#bar button', { hasText: '🚶' }).tap();
        await page.locator('#bar button', { hasText: '👋' }).waitFor({ timeout: 30000 });
        await page.waitForTimeout(4000);
        await see('foot');
        await page.locator('#menu').tap();
        await see('foot-menu');
        await close();
      } catch (e) {
        tell(`${w}x${h} ${lang}: STOPPED ${e.message.split('\n')[0]}`, true);
        await page.screenshot({ path: `${shots}/fit-${w}-${lang}-stopped.jpg`, type: 'jpeg', quality: 60 });
      }
      await context.close();
    }
  }
  tell(`page errors: ${errors.join(' | ') || 'none'}; pictures in ${shots}`, errors.length);
  process.exitCode = wrong ? 1 : 0;
} finally {
  await browser?.close();
  api.kill();
  game.kill();
  site.kill();
}
