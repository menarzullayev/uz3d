// A day of players on a running server of ours: they drive, get out and walk, chat, take jobs, leave and come back.
//   node tools/load/soak.mjs --site http://web --origin http://public:port [--players 500] [--hours 24]
// One CSV line a minute. The server must take the address from x-load-address (GAME_ADDRESS_HEADER): everybody comes
// from here, and one address may hold 40 lines.
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import {
  Flag,
  PROTOCOL,
  readSlow,
  readSnapshot,
  slowFromServer,
  TICK,
  writeInput,
  writeSlow,
} from '../../packages/core/src/protocol.ts';

const { values } = parseArgs({
  options: {
    site: { type: 'string' },
    origin: { type: 'string' },
    players: { type: 'string', default: '500' },
    hours: { type: 'string', default: '24' },
  },
});
const { site, origin } = values;
const players = Number(values.players);
const hours = Number(values.hours);
if (!site || !origin || !(players > 0) || !(hours > 0))
  throw new Error('use: soak.mjs --site http://host --origin http://public:port [--players 500] [--hours 24]');

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const between = (from, to) => from + Math.random() * (to - from);
const MINUTE = 60_000;
const KINDS = ['taxi', 'delivery', 'bus', 'race'];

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
      return -1;
    },
  };
}

const fresh = () => ({
  joins: 0,
  leaves: 0,
  dropped: 0,
  snapshots: 0,
  seconds: 0, // player-seconds inside, what the snapshots are divided by
  accepted: 0,
  done: 0,
  failed: 0,
  walks: 0,
  chats: 0,
  answer: times(),
  refused: new Map(),
});
let minute = fresh();
const total = fresh();
const count = (name, n = 1) => {
  minute[name] += n;
  total[name] += n;
};
const refuse = (code) => {
  for (const m of [minute, total]) m.refused.set(code, (m.refused.get(code) ?? 0) + 1);
};

/** A call of the account service, as a browser makes it. */
async function api(path, token) {
  const r = await fetch(`${site}/api/${path}`, {
    method: 'POST',
    headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw Object.assign(new Error(`${path} ${r.status}`), { status: r.status });
  return r.json();
}

let ending = false;
const bots = Array.from({ length: players }, (_, i) => ({ i, inside: false }));

/** One entry into the city; when the line closes, the next one is planned. */
async function join(bot) {
  if (ending) return;
  let ticket;
  try {
    bot.token ??= (await api('auth/guest')).token;
    ticket = (await api('game/ticket', bot.token)).ticket;
  } catch (e) {
    if (e.status === 401) bot.token = undefined;
    refuse(e.status ? `api-${e.status}` : 'api-unreachable');
    // too many new guests from one address: the limit is per ten minutes
    return void setTimeout(join, between(30_000, 90_000), bot);
  }
  const address = `10.${(bot.i >> 8) & 255}.${bot.i & 255}.1`;
  const socket = new WebSocket(`${site.replace(/^http/, 'ws')}/ws`, { headers: { 'x-load-address': address } });
  socket.binaryType = 'arraybuffer';
  const sent = new Array(256);
  Object.assign(bot, { socket, seq: 0, ack: 0, leaving: false, job: undefined, walk: undefined, speed: 0 });
  const send = (data) => socket.readyState === WebSocket.OPEN && socket.send(data);
  bot.send = send;
  bot.sent = sent;
  socket.onopen = () => send(writeSlow({ type: 'hello', protocol: PROTOCOL, token: ticket }));
  socket.onmessage = ({ data }) => {
    const s = readSnapshot(data);
    if (s) {
      count('snapshots');
      if (s.ack > bot.ack) {
        const ms = performance.now() - sent[s.ack % sent.length];
        minute.answer.add(ms);
        total.answer.add(ms);
      }
      bot.ack = s.ack;
      // the server did not take a step, or moved the player itself: go on from where it says
      if (bot.inside && Math.hypot(s.me.x - bot.x, s.me.z - bot.z) > 30) Object.assign(bot, { x: s.me.x, z: s.me.z });
      return;
    }
    const m = readSlow(slowFromServer, data, 1 << 20);
    if (m?.type === 'welcome') {
      const [x, y, z] = m.spawn;
      const now = Date.now();
      Object.assign(bot, {
        inside: true,
        x,
        y,
        z,
        home: { x, z },
        goal: undefined,
        leaveAt: now + between(5, 40) * MINUTE,
        jobAt: now + between(5, 90) * 1000,
        walkAt: now + between(1, 8) * MINUTE,
        chatAt: now + between(10, 180) * 1000,
      });
      count('joins');
    } else if (m?.type === 'play') for (const e of m.events) hear(bot, e);
    else if (m?.type === 'error') refuse(m.code);
  };
  socket.onclose = (e) => {
    const was = bot.inside;
    bot.inside = false;
    if (ending) return;
    if (bot.leaving) return void setTimeout(join, between(2000, 30_000), bot);
    if (was) count('dropped');
    refuse(`closed-${e.code}${e.reason ? `-${e.reason}` : ''}`);
    setTimeout(join, between(5000, 20_000), bot);
  };
}

/** What the play rules say: a job is accepted as soon as it is offered, then driven along its route. */
function hear(bot, e) {
  if (e.type === 'refused') return refuse(`play-${e.code}`);
  if (e.type !== 'job') return;
  if (e.state === 'offered') bot.send(writeSlow({ type: 'play', cmd: { type: 'job', kind: e.kind, do: 'accept' } }));
  if (e.state === 'offered' || e.state === 'accepted' || e.state === 'picked_up') {
    if (e.state === 'accepted' && !bot.job?.accepted) count('accepted');
    const target = e.target.join();
    // the same target again is only news about the job: the road is kept
    if (bot.job?.target === target) {
      bot.job.accepted ||= e.state === 'accepted';
      return;
    }
    const way = [];
    for (let i = 0; i + 1 < e.route.length; i += 2) way.push([e.route[i], e.route[i + 1]]);
    way.push(e.target);
    bot.job = { kind: e.kind, target, way, waited: 0, accepted: e.state !== 'offered' };
    return;
  }
  count(e.state === 'done' ? 'done' : 'failed');
  bot.job = undefined;
  bot.jobAt = Date.now() + between(10, 60) * 1000;
}

/** One tick of one player. */
function step(bot, dt, now) {
  if (!bot.inside) return;
  if (now >= bot.leaveAt) {
    bot.leaving = true;
    bot.inside = false;
    count('leaves');
    return bot.socket.close();
  }
  if (now >= bot.chatAt) {
    bot.chatAt = now + between(60, 180) * 1000;
    bot.send(writeSlow({ type: 'chat', text: 'salom, sinov' }));
    count('chats');
  }
  let flags = 0;
  let to;
  let most = bot.goal?.speed ?? 12;
  if (bot.walk) {
    flags = Flag.OnFoot;
    most = 1.5;
    to = now < bot.walk.until ? bot.walk.to : [bot.walk.car.x, bot.walk.car.z];
    if (Math.hypot(to[0] - bot.x, to[1] - bot.z) < 1) {
      if (now < bot.walk.until) bot.walk.to = near(bot.walk.car, 25);
      else {
        // back at the car: without the flag the player gets in
        bot.walk = undefined;
        flags = 0;
        to = undefined;
      }
    }
  } else if (bot.job) {
    const { way } = bot.job;
    while (way.length > 1 && Math.hypot(way[0][0] - bot.x, way[0][1] - bot.z) < 3) way.shift();
    to = way[0];
    most = 14;
    // standing on the point is how a job goes on; one that does not is given up
    if (way.length === 1 && Math.hypot(to[0] - bot.x, to[1] - bot.z) < 3) {
      to = undefined;
      bot.job.waited += dt;
      if (bot.job.waited > 40) {
        bot.send(writeSlow({ type: 'play', cmd: { type: 'job', kind: bot.job.kind, do: 'cancel' } }));
        bot.job = undefined;
        bot.jobAt = now + 30_000;
      }
    }
  } else {
    if (now >= bot.jobAt) {
      bot.jobAt = now + between(60, 120) * 1000;
      const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
      bot.send(writeSlow({ type: 'play', cmd: { type: 'job', kind, do: 'ask' } }));
    }
    if (now >= bot.walkAt && bot.speed === 0) {
      bot.walkAt = now + between(3, 10) * MINUTE;
      const car = { x: bot.x, z: bot.z };
      bot.walk = { car, to: near(car, 25), until: now + between(20, 60) * 1000 };
      count('walks');
    }
    if (!bot.goal || Math.hypot(bot.goal.at[0] - bot.x, bot.goal.at[1] - bot.z) < 3)
      bot.goal = { at: near(bot.home, 1500), speed: between(8, 20) };
    // slows to a stand before it gets out
    to = now >= bot.walkAt ? undefined : bot.goal.at;
  }
  const far = to ? Math.hypot(to[0] - bot.x, to[1] - bot.z) : 0;
  // a car gathers speed and brakes gently, so that no job takes it for a crash
  const wanted = to ? Math.min(most, Math.sqrt(8 * far) + 0.5) : 0;
  bot.speed = bot.walk ? (to ? most : 0) : bot.speed + Math.max(-5 * dt, Math.min(4 * dt, wanted - bot.speed));
  if (bot.speed < 0.05) bot.speed = 0;
  if (to && far > 0) {
    const length = Math.min(far, bot.speed * dt);
    bot.yaw = Math.atan2(to[0] - bot.x, to[1] - bot.z);
    bot.x += ((to[0] - bot.x) / far) * length;
    bot.z += ((to[1] - bot.z) / far) * length;
  }
  bot.sent[++bot.seq % bot.sent.length] = performance.now();
  const gas = bot.speed > 0 ? 1 : 0;
  bot.send(writeInput({ seq: bot.seq, gas, steer: 0, flags, x: bot.x, y: bot.y, z: bot.z, yaw: bot.yaw ?? 0 }));
}

function near(point, radius) {
  const angle = Math.random() * 2 * Math.PI;
  const far = Math.sqrt(Math.random()) * radius;
  return [point.x + Math.cos(angle) * far, point.z + Math.sin(angle) * far];
}

let last = performance.now();
setInterval(() => {
  const t = performance.now();
  const dt = Math.min(0.5, (t - last) / 1000);
  last = t;
  const now = Date.now();
  for (const bot of bots) {
    step(bot, dt, now);
    if (bot.inside) count('seconds', dt);
  }
}, 1000 / TICK);

const refusals = (m) => [...m.refused].map(([c, n]) => `${c}:${n}`).join(' ');
const inside = () => bots.filter((b) => b.inside).length;
const health = async () => (await fetch(`${site}/health/game`, { signal: AbortSignal.timeout(10_000) })).json();

console.log(
  'time,minute,in,joins,leaves,dropped,p95ms,rate,tickMs,players,bodies,failures,accepted,done,failed,walks,chats,refused',
);
let failures = 0;
let lines = 0;
async function report() {
  const m = minute;
  minute = fresh();
  const h = await health().catch(() => ({}));
  failures = Math.max(failures, h.failures ?? 0);
  const rate = m.seconds ? (m.snapshots / m.seconds).toFixed(1) : '0';
  console.log(
    [
      new Date().toISOString(),
      lines++,
      inside(),
      m.joins,
      m.leaves,
      m.dropped,
      m.answer.at(0.95),
      rate,
      h.tickMs ?? '',
      h.players ?? '',
      h.bodies ?? '',
      h.failures ?? '',
      m.accepted,
      m.done,
      m.failed,
      m.walks,
      m.chats,
      refusals(m).replaceAll(',', ';'),
    ].join(','),
  );
}

function finish(why) {
  ending = true;
  const rate = total.snapshots / (total.seconds || 1);
  const bad = [
    total.dropped && `${total.dropped} players were dropped`,
    failures && `the server reported ${failures} failures`,
    !(rate >= TICK * 0.9) && `${rate.toFixed(1)} snapshots a second`,
    !(total.answer.at(0.95) <= 200) && `95% of the answers took more than 200 ms`,
  ].filter(Boolean);
  console.log(`# ${why}: joins ${total.joins}, dropped ${total.dropped}, failures ${failures}`);
  console.log(
    `# p95 ${total.answer.at(0.95)} ms, p99 ${total.answer.at(0.99)} ms, ${rate.toFixed(1)} snapshots a second`,
  );
  console.log(`# jobs accepted ${total.accepted}, done ${total.done}, failed ${total.failed}; walks ${total.walks}`);
  console.log(`# refused: ${refusals(total) || 'nothing'}`);
  console.log(`# ${bad.length ? `FAILED: ${bad.join('; ')}` : 'PASSED'}`);
  process.exit(bad.length ? 1 : 0);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => finish('stopped'));

for (const bot of bots) {
  void join(bot);
  await sleep(100);
}
const reports = setInterval(report, MINUTE);
// the day is counted from when the city is full: making the accounts takes a while
for (let waited = 0; inside() < players * 0.95 && waited < 30 * MINUTE; waited += 1000) await sleep(1000);
const began = new Date();
console.log(`# started ${began.toISOString()} with ${inside()} of ${players} in`);
// what the warm-up did does not count: nobody was dropped by a server that was still filling
Object.assign(total, fresh());
await sleep(hours * 60 * MINUTE);
clearInterval(reports);
await report();
finish(`the ${hours} hours are over, ${began.toISOString()} to ${new Date().toISOString()}`);
