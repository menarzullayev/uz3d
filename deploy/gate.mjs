// The door of the public way in. The web server asks it about everything that comes from Cloudflare (Caddyfile): 200
// while the servers have been seen well in the last two minutes, else the page that says the city is being swept. A gate
// that is not there answers nothing, so the door is shut. Before it opens for the first time, and so after every restart
// of the computer, it also wants a dump of the last 26 hours and `tunnel check`.
//   node gate.mjs        the gate, in the container uz3d-gate for as long as the tunnel is wanted
//   node gate.mjs ask    what it says now; ends with 0 when open
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const env = (name, otherwise) => process.env[`GATE_${name}`] ?? otherwise;
const site = env('SITE', 'http://uz3d-web');
const daily = env('DAILY', '/daily');
const port = Number(env('PORT', 8090));
const retry = Number(env('RETRY_MS', 60_000));
const beat = Number(env('BEAT_MS', 30_000));
const stale = Number(env('STALE_MS', 120_000));

const ask = (url) => fetch(url, { signal: AbortSignal.timeout(5000) });

/** What a player needs does not answer. */
async function down() {
  try {
    if (!(await (await ask(`${site}/health/game`)).json()).ok) return 'the game server is not well';
    // 429 is an answer too: the address check asks more than the account server's limit allows
    const api = (await ask(`${site}/api/health`)).status;
    if (api !== 200 && api !== 429) return `the account server answers ${api}`;
  } catch {
    return 'the servers do not answer';
  }
}

/** Looked at before the door opens. */
async function wrong() {
  const why = await down();
  if (why) return why;
  if ((await (await ask(`${site}/health/game`)).json()).failures !== 0) return 'the game server reports failures';
  const fresh = (file) => file.endsWith('.dump') && Date.now() - statSync(`${daily}/${file}`).mtimeMs < 26 * 3_600_000;
  if (!readdirSync(daily).some(fresh)) return 'there is no daily dump of the last 26 hours';
  try {
    await promisify(execFile)(process.execPath, [`${import.meta.dirname}/addresses.mjs`], { timeout: 120_000 });
  } catch (e) {
    return `tunnel check: ${(e.stdout || e.message).trim()}`;
  }
}

async function gate() {
  const page = readFileSync(`${import.meta.dirname}/shut.html`);
  let seen = 0;
  let why = 'not looked yet';
  const open = () => Date.now() - seen < stale;
  http
    .createServer((req, res) => {
      if (req.url === '/why') return res.end(open() ? 'open' : why);
      if (open()) return res.end();
      res.writeHead(503, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'retry-after': '60',
      });
      res.end(page);
    })
    .listen(port);
  // the first process of a container hears no signal it does not ask for, and `docker stop` would wait
  process.on('SIGTERM', () => process.exit(0));
  for (why = await wrong(); why; why = await wrong()) {
    console.log(why);
    await pause(retry);
  }
  seen = Date.now();
  console.log('open');
  for (;;) {
    await pause(beat);
    const now = await down();
    if (now) console.log(now);
    else seen = Date.now();
    why = now ?? '';
  }
}

if (process.argv[2] === 'ask') {
  const said = await (await ask(`http://127.0.0.1:${port}/why`)).text();
  console.log(said);
  process.exitCode = said === 'open' ? 0 : 1;
} else await gate();
