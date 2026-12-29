// From opening the page to where one can drive, through the "Play" of the newcomer's page: the seconds, and every file fetched on the way (S02). The client is built from
// this checkout and served through a stand-in for the web server, which packs what Caddy packs and can be as slow as a
// phone's network. The phone is this computer with a phone's window and a processor four times slower: not a phone.
//   python tools/gpu.py "who: first drive" -- node tools/load/first-drive.mjs [--runs phone-4g,phone,pc-4g,pc]
// `--why` notes which source file asked for each file (the run is slower then: its seconds are not to be compared);
// `--root <checkout>` builds and measures another checkout, served the same way. `--hold <pattern>` answers for the
// files whose address matches only once the game is ready: the game must start without them, and what is left is what
// driving waits for, whatever the computer's speed. `--query '&fx=-opening'` is added to the address.
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync, zstdCompressSync } from 'node:zlib';
import { brotli, MODELS } from '../../deploy/precompress.mjs';
import { assetsDir, home } from '../home.mjs';
import { asking } from './asked.mjs';

const here = path.join(import.meta.dirname, '../..');
const PC = { viewport: { width: 1920, height: 1080 } };
/** A slow 4G: 10 Mbit/s for everything at once, and 100 ms before an answer starts. */
const SLOW = { bytesPerMs: 1250, latency: 100 };

/**
 * Caddy: large built scripts, wasm and models lie packed with brotli (deploy/precompress.mjs), text and the list of
 * tiles go by `encode` (zstd first), the city's models are gzipped beforehand. Pictures and sounds as they are.
 */
const PACKED = /javascript|json|html|css|svg|wasm|gltf-binary/;
const BROTLI = new RegExp(`^/(code/.*\\.(js|css|wasm)|assets/(${MODELS.join('|')})/.*\\.glb)$`);
/** By address, packed once as the build and the upload do: brotli at its hardest takes seconds for the large ones. */
const beforehand = new Map();
function withBrotli(address, body) {
  if (!beforehand.has(address)) beforehand.set(address, brotli(body));
  return beforehand.get(address);
}

/** The stand-in: one line shared by all requests, as a phone has. */
export function front(upstream, net, log, held) {
  let free = 0;
  return http.createServer((req, res) => {
    const headers = { ...req.headers, 'accept-encoding': 'identity', host: new URL(upstream).host };
    const up = http.get(new URL(req.url, upstream), { headers }, async (from) => {
      const chunks = [];
      for await (const c of from) chunks.push(c);
      let body = Buffer.concat(chunks);
      const out = { ...from.headers };
      delete out['transfer-encoding'];
      const name = req.url.split('?')[0];
      if (
        body.length &&
        !out['content-encoding'] &&
        (PACKED.test(out['content-type'] ?? '') || /\.(bin|glb)$/.test(name))
      ) {
        const accepts = req.headers['accept-encoding'] ?? '';
        if (BROTLI.test(name) && body.length > 20_000 && /\bbr\b/.test(accepts)) {
          body = withBrotli(name, body);
          out['content-encoding'] = 'br';
        } else {
          const zstd = !name.endsWith('.glb') && /zstd/.test(accepts);
          body = zstd ? zstdCompressSync(body) : gzipSync(body, { level: 6 });
          out['content-encoding'] = zstd ? 'zstd' : 'gzip';
        }
      }
      out['content-length'] = body.length;
      if (held?.pattern.test(name)) await held.released;
      if (net) await sleep(net.latency);
      res.writeHead(from.statusCode, out);
      let bytes = 0;
      if (net)
        for (let i = 0; i < body.length && !res.destroyed; i += 32_768) {
          const piece = body.subarray(i, i + 32_768);
          // the timer of the computer is coarse: a little of a late start is made up, so the line is not slower than said
          free = Math.max(free, performance.now() - 30) + piece.length / net.bytesPerMs;
          await sleep(Math.max(0, free - performance.now()));
          res.write(piece);
          bytes += piece.length;
        }
      else if (!res.destroyed) {
        res.write(body);
        bytes = body.length;
      }
      res.end();
      log.push({ path: name, bytes, sent: performance.now() });
    });
    up.on('error', () => res.writeHead(502).end());
  });
}

async function measure() {
  // Taken only here: the check of the stand-in runs where nothing is installed.
  const { serve } = await import('../../tests/smoke/harness.ts');
  const { chromium, devices } = createRequire(path.join(here, 'tests/package.json'))('playwright');
  const PHONE = { ...devices['Pixel 7 landscape'] };
  const RUNS = {
    'phone-4g': { tier: 'low', window: PHONE, cpu: 4, net: SLOW },
    phone: { tier: 'low', window: PHONE, cpu: 4 },
    'pc-4g': { tier: 'ultra', window: PC, cpu: 1, net: SLOW },
    pc: { tier: 'ultra', window: PC, cpu: 1 },
  };
  const { values: args } = parseArgs({
    options: {
      runs: { type: 'string', default: Object.keys(RUNS).join(',') },
      out: { type: 'string' },
      why: { type: 'boolean', default: false },
      root: { type: 'string', default: here },
      hold: { type: 'string' },
      query: { type: 'string', default: '' },
    },
  });
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '').replace('T', '-');
  const out = path.resolve(args.out ?? path.join(home(), 'sinovlar/load', stamp));
  fs.mkdirSync(out, { recursive: true });
  process.env.UZ3D_ASSETS = assetsDir();
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-first-'));
  const web = await serve(0, built, path.join(path.resolve(args.root), 'apps/web'));
  // packed before anything is timed: the server's files are not packed while somebody waits for them
  for (const [address, folder] of [
    ['/code', path.join(built, 'code')],
    ...MODELS.map((m) => [`/assets/${m}`, path.join(assetsDir(), m)]),
  ])
    for (const file of fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true }) : []) {
      const name = `${address}/${file.replaceAll('\\', '/')}`;
      // the shared folder is being written by others: a file listed a moment ago may be gone
      if (!BROTLI.test(name) || !fs.existsSync(path.join(folder, file))) continue;
      const body = fs.readFileSync(path.join(folder, file));
      if (body.length > 20_000) withBrotli(name, body);
    }
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
  const report = {};
  const names = args.runs.split(',');
  let server;
  try {
    for (const [i, name] of names.entries()) {
      const run = RUNS[name];
      if (!run) throw new Error(`unknown run ${name}. There are: ${Object.keys(RUNS).join(', ')}`);
      const log = [];
      let release;
      const held = args.hold && { pattern: new RegExp(args.hold), released: new Promise((r) => (release = r)) };
      server = front(web.base, run.net, log, held);
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      const context = await browser.newContext(run.window);
      const page = await context.newPage();
      const errors = [];
      // Noted by the page itself: asked from outside, a first frame that takes seconds would be counted as well.
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (document.getElementById('wait')?.hidden) globalThis.opened ??= performance.now();
        }).observe(document, { subtree: true, childList: true, attributeFilter: ['hidden'] });
      });
      page.on('pageerror', (e) => errors.push(e.message));
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: run.cpu });
      const asked = args.why ? await asking(cdp, built) : undefined;
      const started = performance.now();
      await page.goto(`http://127.0.0.1:${server.address().port}/?tier=${run.tier}${args.query}`, {
        waitUntil: 'commit',
      });
      // The newcomer's page or the main menu, ready, or the page's own words that it failed. Before the page is parsed there is no #wait at all.
      const state = async () => {
        const seen = await page.waitForFunction(
          () => {
            if (document.querySelector('#landing[open], #front[open]')) return 'menu';
            const wait = document.getElementById('wait');
            return wait?.hidden ? 'ready' : wait?.textContent && wait.textContent === wait.dataset.failed && 'failed';
          },
          undefined,
          // a game that waits for a held file never gets ready: that is told sooner
          { timeout: args.hold ? 120_000 : 600_000 },
        );
        return seen.jsonValue();
      };
      let now = await state();
      // It lies over the game while that loads: "Play" is pressed as soon as it is there. The opening film that comes
      // next can be left with any key, so the game is ready when the loading screen has gone.
      if (now === 'menu') {
        await page.click('#landing[open] #landing-play, #front[open] #front-play', { timeout: 600_000 });
        now = await state();
      }
      if (now !== 'ready') throw new Error(`${name}: the game did not start (${now}): ${errors.join('; ')}`);
      // two frames: the first one after the wait screen goes may still be building its shaders
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const ready = performance.now();
      release?.();
      await page.screenshot({ path: path.join(out, `${name}.jpg`), quality: 70, timeout: 120_000 });
      await sleep(run.net ? 40_000 : 15_000);
      const sum = (list) => Number((list.reduce((n, f) => n + f.bytes, 0) / 1e6).toFixed(2));
      const before = log.filter((f) => f.sent <= ready);
      report[name] = {
        seconds: Number(((ready - started) / 1000).toFixed(1)),
        opened: Number(((await page.evaluate(() => globalThis.opened)) / 1000).toFixed(1)),
        megabytesBefore: sum(before),
        filesBefore: before.length,
        megabytesStanding: sum(log),
        errors,
        before: before
          .map((f) => ({ path: f.path, bytes: f.bytes, by: asked?.get(f.path) }))
          .sort((a, b) => b.bytes - a.bytes),
        after: log.filter((f) => f.sent > ready).map((f) => ({ path: f.path, bytes: f.bytes })),
      };
      await context.close();
      server.close().closeAllConnections();
      fs.writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
      const r = report[name];
      console.log(
        `${i + 1}/${names.length} ${name}: open after ${r.opened} s, two frames drawn after ${r.seconds} s, ${r.megabytesBefore} MB before driving (${r.filesBefore} files), ${r.megabytesStanding} MB standing`,
      );
    }
  } finally {
    // a run that failed leaves its stand-in listening, with held requests in it: the process would never end
    server?.close().closeAllConnections();
    await browser.close();
    await web.close();
    fs.rmSync(built, { recursive: true, force: true });
  }
  console.log(out);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await measure();
