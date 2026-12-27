// Artificial players on the real game server, speaking the real protocol.
//   node tools/load/load.mjs                        500 players for a minute, against a server it starts itself
//   node tools/load/load.mjs --players 50 --seconds 5 --spread 100
//   node tools/load/load.mjs --url ws://host/ws     against a running server of ours (never anybody else's)
//   node tools/load/load.mjs --site https://name    through the public way in of ours: each player signs in as a browser
//                                                  does, and asks for the account to be removed at the end
// Its own server takes a free port (UZ3D_GAME_PORT names one) and, where the assets have the road graph, the whole
// city with its traffic: GAME_CITY=prototype GAME_ROADS= gives the server that older measurements were made on.
// A running server takes 40 lines from one address: start it with GAME_ADDRESS_HEADER=x-load-address to load it.
// Exit 1 when a player could not join or was dropped, the server reported a failure, or it did not keep up.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import {
  PROTOCOL,
  readSlow,
  readSnapshot,
  slowFromServer,
  TICK,
  writeInput,
  writeSlow,
} from '../../packages/core/src/protocol.ts';
import { assetsDir } from '../home.mjs';

/** What "keeping up" means: nearly every tick arrives, and the server's answer about an input is fresh. */
const LEAST_RATE = TICK * 0.9;
const MOST_P95 = 200; // ms from sending an input to the snapshot that has it; up to one tick (67 ms) is waiting

const { values } = parseArgs({
  options: {
    players: { type: 'string', default: '500' },
    seconds: { type: 'string', default: '60' },
    /** How far from the start the players drive, metres. Small means everybody sees everybody. */
    spread: { type: 'string', default: '500' },
    url: { type: 'string' },
    site: { type: 'string' },
  },
});
const players = Number(values.players);
const seconds = Number(values.seconds);
const spread = Number(values.spread);
for (const [name, v] of Object.entries({ players, seconds, spread }))
  if (!(v > 0)) throw new Error(`--${name} must be a number above zero`);

/** A port nobody listens on: two runs, or a run beside a developer's server, must not meet on one. */
const freePort = () =>
  new Promise((ok) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => ok(port));
    });
  });

/** A server of our own, so that the run needs nothing to be set up. */
async function start() {
  const port = Number(process.env.UZ3D_GAME_PORT || (await freePort()));
  const main = path.join(import.meta.dirname, '../../apps/game/src/main.ts');
  // Ours alone: whatever the shell has set must not turn on login or point the loaded server at a real database.
  const env = {
    ...process.env,
    GAME_PORT: String(port),
    GAME_HOST: '127.0.0.1',
    GAME_MAX_PLAYERS: String(players),
    GAME_ADDRESS_HEADER: 'x-load-address',
    GAME_ADULTS_ONLY: '0',
    TICKET_PUBLIC_KEY: '',
    DATABASE_URL: '',
  };
  // The server's features read the city. Where there is none (CI, a fresh clone), the tests' stand-in is made.
  if (!fs.existsSync(path.join(assetsDir(), 'city/prototype/scene.json'))) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-load-'));
    process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
    await (await import('../../tests/smoke/sample.ts')).writeSample(dir);
    env.UZ3D_ASSETS = dir;
  }
  const child = spawn(process.execPath, [main], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => child.kill());
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(130));
  await new Promise((ok, fail) => {
    child.once('exit', (code) => fail(new Error(`the game server ended with ${code}`)));
    setTimeout(() => fail(new Error('the game server did not start within 30 s')), 30_000).unref();
    createInterface(child.stdout).on('line', (line) => line.includes(`on port ${port}`) && ok());
  });
  return { url: `ws://127.0.0.1:${port}/ws`, stop: () => child.kill() };
}
const { site } = values;
const address = site ? `${site.replace(/^http/, 'ws').replace(/\/$/, '')}/ws` : values.url;
const server = address ? { url: address, stop: () => {} } : await start();
const health = async () => {
  // the game server's figures are not for the internet
  if (site) return { tickMs: Number.NaN, failures: 0 };
  const r = await fetch(new URL('/health', server.url.replace(/^ws/, 'http')), { signal: AbortSignal.timeout(5000) });
  return r.json();
};

/** Times in whole milliseconds, counted rather than kept: a day-long run must not fill the memory. */
function times() {
  const counts = new Uint32Array(10_001);
  let n = 0;
  return {
    add: (ms) => {
      counts[Math.min(10_000, Math.round(ms))]++;
      n++;
    },
    at: (share) => {
      for (let ms = 0, seen = 0; ms < counts.length; ms++) {
        seen += counts[ms];
        if (seen >= n * share && n) return ms;
      }
      return Number.NaN;
    },
  };
}

let measuring = false;
const answer = times(); // input → snapshot that has it
const ping = times();
let snapshots = 0;
let neighbours = 0;
let down = 0;
let up = 0;
let dropped = 0;
const refusals = new Map();
const bots = [];

/** What a browser does before it may drive: a guest, said to be adult, and a ticket. */
async function signIn() {
  const post = async (path, token, body) => {
    const r = await fetch(new URL(`/api/${path}`, site), {
      method: 'POST',
      headers: {
        ...(body && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`/api/${path} answers ${r.status}`);
    return r.json();
  };
  const { token, account } = await post('auth/guest');
  await post('me/age', token, { birthDate: '1990-01-01' });
  const { ticket } = await post('game/ticket', token);
  // so that made-up players do not stay among the real ones: removed by the server within the hour
  return { ticket, forget: () => post('me/delete', token, { confirm: account.code }) };
}

/** One player: joins, then drives from place to place at a believable speed and reports where it is. */
async function join(i) {
  const who = site ? await signIn() : undefined;
  const from = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
  const socket = new WebSocket(server.url, { headers: site ? {} : { 'x-load-address': from } });
  socket.binaryType = 'arraybuffer';
  const sent = new Array(256); // when each of the last inputs left
  const bot = { socket, inside: false, seq: 0, ack: 0, forget: who?.forget };
  const send = (data) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(data);
    if (measuring) up += data.byteLength;
  };
  let home;
  let goal;
  const newGoal = () => {
    const angle = Math.random() * 2 * Math.PI;
    const far = Math.sqrt(Math.random()) * spread;
    goal = { x: home.x + Math.cos(angle) * far, z: home.z + Math.sin(angle) * far, speed: 8 + Math.random() * 14 };
  };
  bot.drive = (dt) => {
    if (!bot.inside) return;
    const dx = goal.x - bot.x;
    const dz = goal.z - bot.z;
    const left = Math.hypot(dx, dz);
    if (left < 2) return newGoal();
    const step = Math.min(left, goal.speed * dt);
    bot.x += (dx / left) * step;
    bot.z += (dz / left) * step;
    sent[++bot.seq % sent.length] = performance.now();
    const yaw = Math.atan2(dx, dz);
    send(writeInput({ seq: bot.seq, gas: 1, steer: 0, flags: 0, x: bot.x, y: home.y, z: bot.z, yaw }));
  };
  bot.ping = () => bot.inside && send(writeSlow({ type: 'ping', at: performance.now() }));
  socket.onopen = () => send(writeSlow({ type: 'hello', protocol: PROTOCOL, token: who?.ticket }));
  socket.onmessage = ({ data }) => {
    if (measuring) down += data.byteLength;
    const s = readSnapshot(data);
    if (s) {
      if (measuring) {
        snapshots++;
        neighbours += s.others.length;
        if (s.ack > bot.ack) answer.add(performance.now() - sent[s.ack % sent.length]);
      }
      bot.ack = s.ack;
      return;
    }
    const m = readSlow(slowFromServer, data, 1 << 20);
    if (m?.type === 'welcome') {
      const [x, y, z] = m.spawn;
      home = { x, y, z };
      bot.x = x;
      bot.z = z;
      newGoal();
      bot.inside = true;
    } else if (m?.type === 'pong') measuring && ping.add(performance.now() - m.at);
    else if (m?.type === 'error') refusals.set(m.code, (refusals.get(m.code) ?? 0) + 1);
  };
  socket.onclose = () => {
    if (bot.inside && !bot.leaving) dropped++;
    bot.inside = false;
  };
  bots.push(bot);
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let last = performance.now();
const clock = setInterval(() => {
  const now = performance.now();
  for (const b of bots) b.drive(Math.min(0.5, (now - last) / 1000));
  last = now;
}, 1000 / TICK);
const pings = setInterval(() => bots.forEach((b) => b.ping()), 2000);

console.log(`${players} players → ${server.url}`);
for (let i = 0; i < players; i++) {
  await join(i);
  if (i % 10 === 9) await sleep(100); // a hundred a second
}
for (let i = 0; i < 100 && bots.filter((b) => b.inside).length < players; i++) await sleep(100);
await sleep(2000);
const joined = bots.filter((b) => b.inside).length;

const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
measuring = true;
const from = performance.now();
let tickMost = 0;
let tickSum = 0;
let asked = 0;
let failures = 0;
while (performance.now() - from < seconds * 1000) {
  await sleep(Math.min(1000, seconds * 1000 - (performance.now() - from)));
  const h = await health();
  tickMost = Math.max(tickMost, h.tickMs);
  tickSum += h.tickMs;
  asked++;
  failures = h.failures;
  const run = (performance.now() - from) / 1000;
  if (asked % 10 === 0)
    console.log(
      `Progress: ${Math.round(run)}/${seconds} s (${((100 * run) / seconds).toFixed(1)}%), ` +
        `${bots.filter((b) => b.inside).length} in, p95 ${answer.at(0.95)} ms, tick ${h.tickMs} ms`,
    );
}
measuring = false;
const ran = (performance.now() - from) / 1000;
lag.disable();
clearInterval(clock);
clearInterval(pings);
for (const b of bots) {
  b.leaving = true;
  b.socket.close();
}
server.stop();
const stayed = (await Promise.allSettled(bots.map((b) => b.forget?.()))).filter((r) => r.status === 'rejected').length;
if (stayed) console.error(`${stayed} made-up accounts could not be asked to be removed`);

const rate = snapshots / ran / (joined || 1);
const kB = (bytes) => (bytes / ran / (joined || 1) / 1000).toFixed(1);
console.log(
  [
    `joined            ${joined} of ${players}, dropped ${dropped}, server failures ${failures}` +
      (refusals.size ? `, refused: ${[...refusals].map(([c, n]) => `${c} ${n}`).join(', ')}` : ''),
    `snapshots         ${rate.toFixed(1)} a second for each player (the server sends ${TICK})`,
    `neighbours        ${(neighbours / (snapshots || 1)).toFixed(1)} in a snapshot`,
    `input answered in ${answer.at(0.5)} ms half, ${answer.at(0.95)} ms 95%, ${answer.at(0.99)} ms 99%`,
    `ping              ${ping.at(0.5)} ms half, ${ping.at(0.95)} ms 95%`,
    site
      ? 'server tick       not seen from outside: `staging.mjs status` on the house side'
      : `server tick       ${(tickSum / (asked || 1)).toFixed(1)} ms of ${(1000 / TICK).toFixed(0)} ms (smoothed; highest sample ${tickMost})`,
    `payload for one   ${kB(down)} kB/s down, ${kB(up)} kB/s up (without WebSocket and TCP headers)`,
    `server sends      ${((down * 8) / ran / 1e6).toFixed(1)} Mbit/s`,
    `this generator    99% timer interval ${(lag.percentile(99) / 1e6).toFixed(0)} ms (10–25 ms when idle)`,
  ].join('\n'),
);
const bad = [
  joined < players && 'not everybody joined',
  dropped && 'players were dropped',
  failures && 'the server reported failures',
  !(rate >= LEAST_RATE) && `fewer than ${LEAST_RATE} snapshots a second`,
  !(answer.at(0.95) <= MOST_P95) && `95% of the answers took more than ${MOST_P95} ms`,
].filter(Boolean);
for (const b of bad) console.error(`FAILED: ${b}`);
process.exit(bad.length ? 1 : 0);
