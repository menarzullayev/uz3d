// The first pictures of the first scene (public/landing/scene-<place>-<shape>.webp): the live city seen from exactly
// `frame()`, so that a picture turns into the live frame unseen. Taken again whenever the scene changes:
//   UZ3D_PORT=4470 VITE_GAME_URL=ws://127.0.0.1:4570/ws pnpm --filter @uz3d/web dev
//   python tools/gpu.py --surat "ui: scene pictures" -- node apps/web/test/ui/scene-shots.mjs [tower temur chorsu]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '../../../../tests/node_modules/playwright/index.mjs';
import { frame, PLACES } from '../../src/scene/places.ts';
import { SIGHT } from '../../src/ui/scene-sights.ts';

const PAGE = process.env.PAGE ?? 'http://localhost:4470';
const OUT = join(import.meta.dirname, '../../public/landing');
// A picture covers the window (scene.css), so it is exact where the window is narrower than it is. Wide: screens up to
// 2.2 to 1. Tall: phones, whose browser bars leave them between 0.45 and 0.6.
const SHAPES = { wide: [1760, 800], tall: [600, 1000] };
// `frame()` steps the camera back by the window's shape, until it is as tall as a phone. The tall picture is wider than a
// phone, to cover more windows, and takes a phone's camera: the near car would otherwise be seen double as it fades.
const PHONE_ASPECT = 0.46;
const MOST = 150_000;

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PLACES);
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] });
const all = names.length * Object.keys(SHAPES).length;
const began = performance.now();
let done = 0;
for (const name of names)
  for (const [shape, [width, height]] of Object.entries(SHAPES)) {
    const place = PLACES[name];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    let [pending, last] = [0, Date.now()];
    page.on('request', () => [pending++, (last = Date.now())]);
    for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => [pending--, (last = Date.now())]);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The scene is kept at `still`: the frame `living` begins with, the passing traffic not yet moved (it is the same
    // every time). `__alive` says that the game has asked for `living`: the hero is by the car.
    await page.addInitScript(() => {
      const keep = () => {
        const scene = window.uz3d?.find('scene');
        if (!scene) return requestAnimationFrame(keep);
        scene.go = () => {
          window.__alive = true;
        };
      };
      requestAnimationFrame(keep);
    });
    await page.goto(
      `${PAGE}/?debug&scene=${name}&hour=18.5&weather=rain:0,cloud:0.35&fx=-opening,-parallax&tier=${width < height ? 'low' : 'high'}`,
    );
    await page.waitForFunction(() => window.uz3d && document.getElementById('wait').hidden, null, { timeout: 180_000 });
    // a slow headless browser must not be given a coarser picture (engine/pace.ts)
    await page.evaluate(() => {
      window.uz3d.stage.sharpen = () => {};
    });
    // the car's ground: the physics have it once the car stands on it
    const ground = await (
      await page.waitForFunction(
        ([x, z]) => {
          const y = window.uz3d.find('ground')?.(x, z);
          return y === undefined ? undefined : { y };
        },
        [place.car.x, place.car.z],
        { timeout: 180_000 },
      )
    ).jsonValue();
    const { eye, aim } = frame(place, ground.y, width < height ? PHONE_ASPECT : width / height);
    await page.addStyleTag({ content: 'body > :not(#view) { display: none !important }' });
    // the last word before the picture is drawn: the scene's own sway is not in it
    await page.evaluate(
      ([eye, aim]) => {
        const { stage } = window.uz3d;
        const draw = stage.render;
        stage.render = function (...all) {
          stage.camera.position.set(...eye);
          stage.camera.lookAt(...aim);
          stage.camera.updateMatrixWorld(true);
          return draw.apply(this, all);
        };
      },
      [eye.toArray(), aim.toArray()],
    );
    await page.waitForFunction((code) => window.uz3d.stage.scene.getObjectByName(code), SIGHT[name], {
      timeout: 180_000,
    });
    await page.waitForFunction(() => window.__alive && window.uz3d.find('scene').phase === 'still', null, {
      timeout: 180_000,
    });
    for (const since = Date.now(); (pending > 0 || Date.now() - last < 3000) && Date.now() - since < 120_000; )
      await sleep(250);
    await sleep(3000); // shaders of what came last
    const png = await page.screenshot({ timeout: 120_000 });
    const webp = await page.evaluate(
      async ([b64, most]) => {
        const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const canvas = new OffscreenCanvas(picture.width, picture.height);
        canvas.getContext('2d').drawImage(picture, 0, 0);
        for (let quality = 0.86; ; quality -= 0.04) {
          const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
          if (blob.size <= most || quality < 0.3)
            return { quality, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
        }
      },
      [png.toString('base64'), MOST],
    );
    const file = join(OUT, `scene-${name}-${shape}.webp`);
    writeFileSync(file, new Uint8Array(webp.bytes));
    await page.close();
    done++;
    const spent = (performance.now() - began) / 1000;
    console.log(
      `Progress: ${done}/${all} (${Math.round((100 * done) / all)}%) ${name} ${shape} ${width}x${height} ` +
        `${(webp.bytes.length / 1000).toFixed(0)} KB q${webp.quality.toFixed(2)} ground ${ground.y.toFixed(1)} ` +
        `elapsed ${spent.toFixed(0)} s, ETA ${((spent / done) * (all - done)).toFixed(0)} s`,
    );
    if (errors.length) console.log('page errors:', errors.join(' | '));
    if (webp.bytes.length > MOST) process.exitCode = 1;
  }
await browser.close();
