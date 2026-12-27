// Whether the public way in may open. Runs in the container uz3d-gate for as long as the tunnel is wanted. After a
// restart of the computer nothing has been checked, so it shuts first, and writes /gate/open once the servers answer,
// a dump of the last 26 hours is there and `tunnel check` passes; until then it looks again, and /gate/why says what it
// saw. The web server lets nobody from outside in without that file (Caddyfile).
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

const site = process.env.GATE_SITE ?? 'http://uz3d-web';
const gate = process.env.GATE_DIR ?? '/gate';
const daily = process.env.GATE_DAILY ?? '/daily';

const ask = (path) => fetch(site + path, { signal: AbortSignal.timeout(5000) });

async function wrong() {
  try {
    if (!(await (await ask('/health/game')).text()).includes('"failures":0')) return 'the game server reports failures';
    // 429 is an answer too: the check below asks more than the account server's limit allows
    const api = (await ask('/api/health')).status;
    if (api !== 200 && api !== 429) return `the account server answers ${api}`;
  } catch {
    return 'the servers do not answer';
  }
  const fresh = (file) => file.endsWith('.dump') && Date.now() - statSync(`${daily}/${file}`).mtimeMs < 26 * 3_600_000;
  if (!readdirSync(daily).some(fresh)) return 'there is no daily dump of the last 26 hours';
  try {
    execFileSync(process.execPath, [`${import.meta.dirname}/addresses.mjs`], { timeout: 120_000, encoding: 'utf8' });
  } catch (e) {
    return `tunnel check: ${(e.stdout || e.message).trim()}`;
  }
}

// the first process of a container hears no signal it does not ask for, and `docker stop` would wait
process.on('SIGTERM', () => process.exit(0));
rmSync(`${gate}/open`, { force: true });
for (let why = await wrong(); why; why = await wrong()) {
  writeFileSync(`${gate}/why`, `${why}\n`);
  console.log(why);
  await pause(Number(process.env.GATE_RETRY_MS ?? 60_000));
}
rmSync(`${gate}/why`, { force: true });
writeFileSync(`${gate}/open`, '');
console.log('open');
// stays: ended, it would be started again by its restart rule, and that shuts the way in
setInterval(() => {}, 3_600_000);
