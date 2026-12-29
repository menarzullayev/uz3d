// What a change does to the picture: the city from twenty fixed places, here and in another checkout.
//   node tests/visual/diff.ts <other checkout, usually main>
// The report goes to tests/out/visual/report.md, with a picture of the difference for every changed view.
// It reports and does not judge: a changed picture is often what was wanted. It fails only if this code cannot draw.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser } from 'playwright';
import { type Game, launch, open, serve, shots, useAssets } from '../smoke/harness.ts';

/** Where the eye is and what it looks at, metres. The names say what a reviewer should expect to see. */
type View = [name: string, eye: [number, number, number], aim: [number, number, number]];
/** Street level is drawn as a phone draws it, the rest as a computer does. */
const VIEWS: Record<'low' | 'high', View[]> = {
  low: [
    ['west-street', [-620, 2.2, 30], [-400, 3, 20]],
    ['square', [-90, 2.4, 60], [60, 8, 0]],
    ['corner', [-160, 3, 120], [40, 6, -30]],
    ['start-north', [44, 2.2, -192], [10, 2, 0]],
    ['start-south', [44, 2.2, -192], [90, 2, -420]],
    ['facades', [30, 4, -150], [60, 12, -180]],
    ['centre-north', [0, 2, 0], [0, 3, -200]],
    ['centre-east', [0, 2, 0], [200, 3, 0]],
    ['centre-south', [0, 2, 0], [0, 3, 200]],
    ['centre-west', [0, 2, 0], [-200, 3, 0]],
  ],
  high: [
    ['low-flight', [120, 5, 140], [0, 6, 0]],
    ['roofs', [0, 30, 80], [0, 0, -60]],
    ['roofs-west', [-300, 30, -300], [0, 0, 0]],
    ['roofs-east', [300, 30, 300], [0, 0, 0]],
    ['district', [420, 60, 420], [0, 5, -60]],
    ['district-south', [-300, 90, 500], [-80, 10, -100]],
    ['from-north', [0, 150, -700], [0, 0, 0]],
    ['from-west', [-700, 150, 0], [0, 0, 0]],
    ['horizon', [700, 260, 900], [-100, 0, -200]],
    ['map', [0, 600, 1], [0, 0, 0]],
  ],
};
const PORT = Number(process.env.UZ3D_VISUAL_PORT ?? 0); // 0: any free one, so two checkouts can compare at once

/** Draws every view of one checkout into `picture(name)`. Time stands still, so two runs give the same pixels. */
async function draw(browser: Browser, checkout: string, picture: (name: string) => string) {
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-visual-'));
  let web: Awaited<ReturnType<typeof serve>> | undefined;
  try {
    web = await serve(PORT, built, path.join(checkout, 'apps/web'));
    for (const [tier, views] of Object.entries(VIEWS)) {
      const { page, check, settle, close } = await open(
        { browser, base: web.base, shot: picture(`failed-${tier}`) },
        `?debug&still&tier=${tier}`,
        { viewport: { width: 960, height: 540 } },
        undefined,
        async (page) => {
          await page.clock.install({ time: new Date('2027-01-01T12:00:00Z') });
          await page.clock.pauseAt(new Date('2027-01-01T12:00:01Z'));
        },
      );
      const look = async ([, eye, aim]: View) => {
        await page.evaluate(
          ([eye, aim]) => {
            const { camera } = (window as unknown as Game).uz3d.stage;
            camera.position.set(...eye);
            camera.lookAt(...aim);
          },
          [eye, aim] as const,
        );
        // A few frames, so that what is loaded or hidden by distance follows the camera. One step is one frame: a single
        // long step would draw six or seven, and the walkers and cars would not stand in the same places twice.
        for (let i = 0; i < 6; i++) await page.clock.runFor(16);
        // A step only asks for the drawing. Without a graphics card it piles up, and the first screenshot had to wait
        // for every frame before it, past its time limit: reading one pixel waits here, where nothing times it.
        await page.evaluate(() => {
          const { canvas } = (window as unknown as { uz3d: { stage: { canvas: HTMLCanvasElement } } }).uz3d.stage;
          const gl = canvas.getContext('webgl2')!;
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        });
      };
      await check(async () => {
        await page.locator('#wait').waitFor({ state: 'hidden', timeout: 120_000 });
        // What a view needs arrives late: the first round asks for everything, the second takes the pictures.
        for (const view of views) {
          await look(view);
          await settle();
        }
        let slowest = 0;
        for (const view of views) {
          await look(view);
          const asked = performance.now();
          // A machine without a graphics card needs seconds for one frame of the high tier, and is often shared.
          await page.screenshot({ path: picture(view[0]), animations: 'disabled', timeout: 120_000 });
          slowest = Math.max(slowest, performance.now() - asked);
        }
        console.log(`${tier}: the slowest of ${views.length} screenshots took ${(slowest / 1000).toFixed(1)} s`);
      });
      await close();
    }
  } finally {
    await web?.close();
    fs.rmSync(built, { recursive: true, force: true });
  }
}

/** Share of pixels that differ, and the new picture faded with those pixels in red. */
async function compare(browser: Browser, before: string, after: string, marked: string) {
  const page = await browser.newPage();
  const url = (file: string) => `data:image/png;base64,${fs.readFileSync(file, 'base64')}`;
  const r = await page.evaluate(
    async ([a, b]) => {
      const load = async (src: string) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, img.width, img.height);
      };
      const [old, now] = [await load(a), await load(b)];
      const out = new ImageData(now.width, now.height);
      let changed = 0;
      for (let i = 0; i < now.data.length; i += 4) {
        const differs = [0, 1, 2].some((k) => Math.abs(now.data[i + k] - old.data[i + k]) > 2);
        changed += Number(differs);
        for (let k = 0; k < 3; k++) out.data[i + k] = differs ? (k ? 0 : 255) : 160 + (now.data[i + k] * 3) / 8;
        out.data[i + 3] = 255;
      }
      const canvas = document.body.appendChild(document.createElement('canvas'));
      canvas.width = now.width;
      canvas.height = now.height;
      canvas.getContext('2d')!.putImageData(out, 0, 0);
      return { share: changed / (now.width * now.height), png: canvas.toDataURL() };
    },
    [url(before), url(after)],
  );
  await page.close();
  if (r.share) fs.writeFileSync(marked, Buffer.from(r.png.split(',')[1], 'base64'));
  return r.share;
}

const other = process.argv[2];
if (!other) throw new Error('usage: node tests/visual/diff.ts <other checkout>');
const assets = useAssets();
await assets.ready;
shots('visual'); // an empty folder
const folder = (name: string) => {
  const dir = path.join(import.meta.dirname, '../out/visual', name);
  fs.mkdirSync(dir, { recursive: true });
  return (file: string) => path.join(dir, `${file}.png`);
};
const [before, after, marked] = [folder('before'), folder('after'), folder('changed')];
const browser = await launch();
let report: string;
try {
  await draw(browser, path.join(import.meta.dirname, '../..'), after);
  const failed = await draw(browser, path.resolve(other), before).then(
    () => undefined,
    (e: Error) => e.message.replace(/\s*Call log:[\s\S]*?(?=page errors:|$)/, '\n'), // the log of the waiting says nothing
  );
  if (failed) report = `The other checkout could not be drawn, so there is nothing to compare: ${failed}`;
  else {
    const rows: string[] = [];
    for (const [tier, views] of Object.entries(VIEWS))
      for (const [name] of views) {
        const share = await compare(browser, before(name), after(name), marked(name));
        if (share) rows.push(`| ${name} | ${tier} | ${share < 0.0001 ? 'under 0.01' : (share * 100).toFixed(2)} % |`);
      }
    report = rows.length
      ? [`${rows.length} of 20 views changed.`, '', '| view | tier | pixels |', '|---|---|---|', ...rows].join('\n')
      : 'None of the 20 views changed.';
  }
} finally {
  await browser.close();
  assets.remove();
}
report = `### The city from twenty places\n\n${report}\n`;
fs.writeFileSync(path.join(import.meta.dirname, '../out/visual/report.md'), report);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
console.log(report);
