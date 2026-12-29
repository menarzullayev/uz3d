// The owner's blind choice: our picture beside the closest competitor picture, order and sides shuffled, names shown
// after the last choice.
//   node tools/duel/pairs.mjs <run folder of duel.mjs>
// Which competitor picture answers which view, and what of it is cut away, is written outside the repository, in
// sinovlar/duel/rivals.json of the main folder:
//   [{ "section": "3D scene", "theme": "S06", "view": "cab", "hour": "day", "file": "<from the main folder>",
//      "crop": [x, y, w, h], "ours": [x, y, w, h], "masks": [[x, y, w, h]], "oursMasks": [[x, y, w, h]] }]
// `crop` and `masks` are theirs, `ours` and `oursMasks` ours (`ours` is `crop` when not given), all in fractions of the
// picture they are cut from. A mask covers a logo, a plate or a text. Both sides come out at one size through one
// encoder.
// The pairs are cut once, into <run>/pairs; run again, the same page is served with the choices made so far.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { home } from '../home.mjs';
import { serve } from './serve.mjs';

const given = path.resolve(process.argv[2] ?? '.');
// of a `--branch` run the branch's own pictures are judged
const run = fs.existsSync(path.join(given, 'after')) ? path.join(given, 'after') : given;
const out = path.join(run, 'pairs');
const key = path.join(out, 'key.json');

const url = (file) => `data:image/jpeg;base64,${fs.readFileSync(file, 'base64')}`;

async function cut() {
  const { chromium } = createRequire(path.join(import.meta.dirname, '../../tests/package.json'))('playwright');
  const list = JSON.parse(fs.readFileSync(path.join(home(), 'sinovlar/duel/rivals.json'), 'utf8'));
  const sections = [...new Set(list.map((p) => p.section))];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  // the sections stay apart, in the order the file first names them
  list.sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section));
  fs.mkdirSync(out, { recursive: true });
  const pairs = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const p of list) {
      const ours = path.join(run, `${p.view}.${p.hour}.jpg`);
      if (!fs.existsSync(ours)) throw new Error(`rivals.json names ${p.view}.${p.hour}, which ${run} has not drawn`);
      const both = await page.evaluate(
        async ({ ours, theirs, crop, own = crop, masks = [], oursMasks = [] }) => {
          const load = async (src) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            return img;
          };
          const [a, b] = [await load(ours), await load(theirs)];
          const ratio = (crop[2] * b.width) / (crop[3] * b.height);
          // The same part of each picture, narrowed around its middle to the shape of the competitor's.
          const cuts = [
            [a, own, oursMasks],
            [b, crop, masks],
          ].map(([img, [x, y, w, h], covered]) => {
            let [sx, sy, sw, sh] = [x * img.width, y * img.height, w * img.width, h * img.height];
            if (sw / sh > ratio) [sx, sw] = [sx + (sw - sh * ratio) / 2, sh * ratio];
            else [sy, sh] = [sy + (sh - sw / ratio) / 2, sw / ratio];
            return { img, from: [sx, sy, sw, sh], covered };
          });
          // Never scaled up: the smaller of the two sets the size, so that sharpness gives nothing away.
          const width = Math.floor(Math.min(960, ...cuts.map((c) => c.from[2])));
          const size = [width, Math.round(width / ratio)];
          return cuts.map(({ img, from, covered }) => {
            const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] });
            const g = canvas.getContext('2d');
            g.imageSmoothingQuality = 'high';
            g.drawImage(img, ...from, 0, 0, ...size);
            // Covered with the colour around it: a black box would draw the eye and say which side has something to hide.
            const [sx, sy, sw, sh] = from;
            for (const [mx, my, mw, mh] of covered) {
              const x = Math.round(((mx * img.width - sx) * size[0]) / sw);
              const y = Math.round(((my * img.height - sy) * size[1]) / sh);
              const w = Math.round((mw * img.width * size[0]) / sw);
              const h = Math.round((mh * img.height * size[1]) / sh);
              const around = g.getImageData(x - 3, y - 3, w + 6, h + 6).data;
              const sum = [0, 0, 0];
              let n = 0;
              for (let k = 0; k < around.length; k += 4) {
                const [px, py] = [(k / 4) % (w + 6), Math.floor(k / 4 / (w + 6))];
                // only the rim, and only what is inside the picture
                if ((px >= 3 && px < w + 3 && py >= 3 && py < h + 3) || !around[k + 3]) continue;
                for (let c = 0; c < 3; c++) sum[c] += around[k + c];
                n++;
              }
              g.filter = 'blur(2px)';
              g.fillStyle = `rgb(${sum.map((v) => Math.round(v / (n || 1)))})`;
              g.fillRect(x, y, w, h);
              g.filter = 'none';
            }
            return canvas.toDataURL('image/jpeg', 0.9);
          });
        },
        {
          ours: url(ours),
          theirs: url(path.join(home(), p.file)),
          crop: p.crop,
          own: p.ours,
          masks: p.masks,
          oursMasks: p.oursMasks,
        },
      );
      const oursIs = Math.random() < 0.5 ? 'a' : 'b';
      for (const [i, side] of [oursIs, oursIs === 'a' ? 'b' : 'a'].entries())
        fs.writeFileSync(path.join(out, `${pairs.length}${side}.jpg`), Buffer.from(both[i].split(',')[1], 'base64'));
      pairs.push({ section: p.section, theme: p.theme, view: p.view, hour: p.hour, rival: p.file, ours: oursIs });
    }
  } finally {
    await browser.close();
  }
  if (!pairs.length) throw new Error('rivals.json names no pair');
  fs.writeFileSync(key, `${JSON.stringify(pairs, null, 2)}\n`);
}

if (!fs.existsSync(key)) await cut();
const pairs = JSON.parse(fs.readFileSync(key, 'utf8'));
const server = serve(out, pairs).listen(Number(process.env.UZ3D_DUEL_PORT ?? 0), '127.0.0.1', () =>
  console.log(`${pairs.length} pairs: http://localhost:${server.address().port}/ (choices go to ${out})`),
);
