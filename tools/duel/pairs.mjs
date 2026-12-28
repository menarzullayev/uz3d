// The owner's blind choice: our picture beside the closest competitor picture, sides shuffled, names shown after.
//   node tools/duel/pairs.mjs <run folder of duel.mjs>
// Which competitor picture answers which view, and what of it is cut away, is written outside the repository, in
// sinovlar/duel/rivals.json of the main folder:
//   [{ "view": "cab", "hour": "day", "file": "<from the main folder>", "crop": [x, y, w, h], "masks": [[x, y, w, h]] }]
// Fractions of the picture. Both sides get the same cut and the same patches, so that neither gives itself away; `ours`
// ([x, y, w, h]) moves our cut where our camera frames lower or higher than theirs, so that nothing of ours is cut off.
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { home } from '../home.mjs';

const { chromium } = createRequire(path.join(import.meta.dirname, '../../tests/package.json'))('playwright');
const given = path.resolve(process.argv[2] ?? '.');
// of a `--branch` run the branch's own pictures are judged
const run = fs.existsSync(path.join(given, 'after')) ? path.join(given, 'after') : given;
const list = JSON.parse(fs.readFileSync(path.join(home(), 'sinovlar/duel/rivals.json'), 'utf8'));
const out = path.join(run, 'pairs');
fs.mkdirSync(out, { recursive: true });

const url = (file) => `data:image/jpeg;base64,${fs.readFileSync(file, 'base64')}`;
const pairs = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const p of list) {
    const ours = path.join(run, `${p.view}.${p.hour}.jpg`);
    if (!fs.existsSync(ours)) continue;
    const cut = await page.evaluate(
      async ({ ours, theirs, crop, own = crop, masks }) => {
        const load = async (src) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          return img;
        };
        const [a, b] = [await load(ours), await load(theirs)];
        const ratio = (crop[2] * b.width) / (crop[3] * b.height);
        const size = [960, Math.round(960 / ratio)];
        return [a, b].map((img, side) => {
          const [x, y, w, h] = side ? crop : own;
          // The same part of the picture, narrowed around its middle to the shape of the competitor's.
          let [sx, sy, sw, sh] = [x * img.width, y * img.height, w * img.width, h * img.height];
          if (sw / sh > ratio) [sx, sw] = [sx + (sw - sh * ratio) / 2, sh * ratio];
          else [sy, sh] = [sy + (sh - sw / ratio) / 2, sw / ratio];
          const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] });
          const g = canvas.getContext('2d');
          g.drawImage(img, sx, sy, sw, sh, 0, 0, ...size);
          g.fillStyle = '#222';
          for (const [mx, my, mw, mh] of masks ?? [])
            g.fillRect(mx * size[0], my * size[1], mw * size[0], mh * size[1]);
          return canvas.toDataURL('image/jpeg', 0.92);
        });
      },
      { ours: url(ours), theirs: url(path.join(home(), p.file)), crop: p.crop, own: p.ours, masks: p.masks },
    );
    const oursIs = Math.random() < 0.5 ? 'a' : 'b';
    for (const [i, side] of [oursIs, oursIs === 'a' ? 'b' : 'a'].entries())
      fs.writeFileSync(path.join(out, `${pairs.length}${side}.jpg`), Buffer.from(cut[i].split(',')[1], 'base64'));
    pairs.push({ view: p.view, hour: p.hour, rival: p.file, ours: oursIs });
  }
} finally {
  await browser.close();
}
if (!pairs.length) throw new Error('no pair: rivals.json names no view that this run has drawn');

const html = `<!doctype html><meta charset="utf-8"><title>Qaysi biri yaxshiroq?</title>
<style>body{font:16px system-ui;background:#111;color:#eee;margin:16px}section{display:flex;gap:8px;margin:0 0 24px}
button{all:unset;flex:1;cursor:pointer;text-align:center}img{width:100%;display:block;outline:3px solid transparent}
button:hover img{outline-color:#777}.picked img{outline-color:#2bd}</style>
<h1>Qaysi biri yaxshiroq?</h1><p>Yaxshisini bosing. Kimniki ekani tanlaganingizdan keyin chiqadi.</p><p id="score"></p>
<main></main><script>
const done = [];
for (let i = 0; i < ${pairs.length}; i++) {
  const row = document.querySelector('main').appendChild(document.createElement('section'));
  for (const side of ['a', 'b']) {
    const button = row.appendChild(document.createElement('button'));
    button.innerHTML = '<img src="' + i + side + '.jpg" alt="' + side + '"><span></span>';
    button.onclick = async () => {
      if (row.dataset.done) return;
      row.dataset.done = 1;
      const { ours } = await (await fetch('pick', { method: 'POST', body: JSON.stringify({ i, side }) })).json();
      button.className = 'picked';
      [...row.children].forEach((b, k) => (b.lastChild.textContent = ['a', 'b'][k] === ours ? 'bizniki' : 'raqobatchi'));
      done.push(side === ours);
      document.getElementById('score').textContent =
        'Tanlandi ' + done.length + '/${pairs.length}, bizniki ' + done.filter(Boolean).length;
    };
  }
}
</script>`;
fs.writeFileSync(path.join(out, 'index.html'), html);

const choices = [];
const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/pick') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const { i, side } = JSON.parse(body);
      const pair = pairs[i];
      choices.push({ ...pair, picked: side === pair.ours ? 'ours' : 'theirs' });
      fs.writeFileSync(path.join(out, 'choices.json'), `${JSON.stringify(choices, null, 2)}\n`);
      res.end(JSON.stringify({ ours: pair.ours }));
    });
    return;
  }
  const name = req.url === '/' ? 'index.html' : (/^\/(\d+[ab]\.jpg)$/.exec(req.url)?.[1] ?? '');
  if (!name) return res.writeHead(404).end();
  res.setHeader('Content-Type', name.endsWith('.jpg') ? 'image/jpeg' : 'text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(out, name)));
});
server.listen(Number(process.env.UZ3D_DUEL_PORT ?? 0), '127.0.0.1', () =>
  console.log(`${pairs.length} pairs: http://127.0.0.1:${server.address().port}/ (choices go to ${out})`),
);
