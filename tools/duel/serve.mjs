// The page of the blind choice (pairs.mjs cuts the pictures). Which side is ours stays on this side of the wire until
// every pair has been chosen; the choices go to choices.json as they are made, so a restart loses nothing.
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const page = (sections) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Qaysi biri yaxshiroq?</title>
<style>body{font:16px system-ui;background:#111;color:#eee;margin:16px}section{display:flex;gap:8px;margin:0 0 24px}
button{all:unset;flex:1;cursor:pointer;text-align:center}img{width:100%;display:block;outline:4px solid transparent}
button:hover img{outline-color:#777}button:focus-visible img{outline-color:#fff}.picked img{outline-color:#2bd}
#score{position:sticky;top:0;background:#111;padding:8px 0;margin:0;font-weight:600;z-index:1}
@media (max-width:700px){section{flex-direction:column}}</style>
<h1>Qaysi biri yaxshiroq?</h1>
<p>Har juftda yaxshiroq ko‘ringanini bosing. Hammasi tanlangach natija chiqadi; ungacha fikringizni o‘zgartirsangiz bo‘ladi.</p>
<p id="score"></p><main></main><script>
const sections = ${JSON.stringify(sections)};
const main = document.querySelector('main');
const rows = sections.map((name, i) => {
  if (name !== (sections[i - 1] ?? '')) main.appendChild(document.createElement('h2')).textContent = name;
  const row = main.appendChild(document.createElement('section'));
  for (const side of ['a', 'b']) {
    const button = row.appendChild(document.createElement('button'));
    button.innerHTML = '<img src="' + i + side + '.jpg" alt="' + (i + 1) + '-juft, ' + (side === 'a' ? 'chap' : 'o‘ng') + '"><span></span>';
    button.dataset.side = side;
    button.onclick = async () => show(await (await fetch('pick', { method: 'POST', body: JSON.stringify({ i, side }) })).json());
  }
  return row;
});
function show({ picks, result }) {
  rows.forEach((row, i) => {
    for (const b of row.children) {
      b.classList.toggle('picked', b.dataset.side === picks[i]);
      if (result) b.lastChild.textContent = b.dataset.side === result[i].ours ? 'bizniki' : 'raqobatchi';
    }
  });
  let text = 'Tanlandi ' + picks.filter(Boolean).length + '/' + sections.length;
  if (result) {
    const count = (rs) => rs.filter((r) => r.chose === 'ours').length + '/' + rs.length;
    // each part is counted by itself: pictures of the screen's controls say nothing about the city
    text = 'Natija, bizniki tanlandi. ' + [...new Set(sections)].map((name) => {
      const part = result.filter((_, i) => sections[i] === name);
      const themes = [...new Set(part.map((r) => r.theme))].map((t) => t + ' ' + count(part.filter((r) => r.theme === t)));
      return (name ? name + ': ' : '') + count(part) + ' (' + themes.join(', ') + ')';
    }).join('. ');
  }
  document.getElementById('score').textContent = text;
}
fetch('state').then((r) => r.json()).then(show);
</script>`;

/** `pairs` are { theme, ours: 'a' | 'b', section?, ... }, those of one section together; the pictures `<i>a.jpg` and `<i>b.jpg` are in `dir`. */
export function serve(dir, pairs) {
  const file = path.join(dir, 'choices.json');
  const picks = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).picks : pairs.map(() => null);
  const chose = (p, i) => picks[i] && (picks[i] === p.ours ? 'ours' : 'theirs');
  const done = () => picks.every(Boolean);
  const state = () => ({
    picks,
    ...(done() && { result: pairs.map((p, i) => ({ theme: p.theme, ours: p.ours, chose: chose(p, i) })) }),
  });
  const json = (res) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(state()));

  return createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/pick') {
      let body = '';
      req.on('data', (d) => {
        body += d;
        if (body.length > 200) req.destroy();
      });
      req.on('end', () => {
        let choice;
        try {
          choice = JSON.parse(body);
        } catch {}
        const { i, side } = choice ?? {};
        if (!Number.isInteger(i) || !pairs[i] || (side !== 'a' && side !== 'b')) return res.writeHead(400).end();
        // Once the names are out nothing changes.
        if (!done()) {
          picks[i] = side;
          // the file says whose was whose only when the page does
          const answers = done() ? pairs.map((p, k) => ({ ...p, picked: chose(p, k) })) : undefined;
          fs.writeFileSync(file, `${JSON.stringify({ picks, answers }, null, 2)}\n`);
        }
        json(res);
      });
      return;
    }
    if (req.url === '/state') return json(res);
    if (req.url === '/')
      return res.setHeader('Content-Type', 'text/html; charset=utf-8').end(page(pairs.map((p) => p.section ?? '')));
    const picture = /^\/(\d+[ab]\.jpg)$/.exec(req.url)?.[1];
    if (!picture || !fs.existsSync(path.join(dir, picture))) return res.writeHead(404).end();
    res.setHeader('Content-Type', 'image/jpeg').end(fs.readFileSync(path.join(dir, picture)));
  });
}
