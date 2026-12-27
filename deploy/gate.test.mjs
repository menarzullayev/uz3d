// The gate of the public way in: shut until the servers answer, a dump is fresh and the address check passes; then open
// while the servers have been seen lately, and shut again when they have not.
//   node --test deploy/gate.test.mjs
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const freePort = () =>
  new Promise((ok) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => ok(port));
    });
  });

test('the gate is shut with the page until everything passes, and again when the servers are gone', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-gate-'));
  const file = (name) => path.join(dir, name);
  fs.mkdirSync(file('daily'));
  for (const f of ['gate.mjs', 'shut.html']) fs.copyFileSync(path.join(import.meta.dirname, f), file(f));
  // the address check beside it: a stand-in that fails while `bad` is there
  fs.writeFileSync(
    file('addresses.mjs'),
    "import fs from 'node:fs';\nif (fs.existsSync(new URL('bad', import.meta.url))) { console.log('one address got 30 lines'); process.exitCode = 1; }\n",
  );
  fs.writeFileSync(file('bad'), '');
  let failures = 2;
  let gone = false;
  const site = http.createServer((req, res) =>
    gone ? req.socket.destroy() : res.end(req.url === '/health/game' ? JSON.stringify({ ok: true, failures }) : ''),
  );
  await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
  const port = await freePort();
  const env = {
    ...process.env,
    GATE_SITE: `http://127.0.0.1:${site.address().port}`,
    GATE_DAILY: file('daily'),
    GATE_PORT: String(port),
    GATE_RETRY_MS: '50',
    GATE_BEAT_MS: '50',
    GATE_STALE_MS: '1000',
  };
  const gate = spawn(process.execPath, [file('gate.mjs')], { env, stdio: 'ignore' });
  t.after(async () => {
    const exited = new Promise((ok) => gate.once('exit', ok));
    if (gate.kill()) await exited;
    site.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const get = async (url) => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${url}`);
      return { status: r.status, headers: r.headers, text: await r.text() };
    } catch {
      return { status: 0, text: '' }; // not listening yet
    }
  };
  const until = async (what, holds) => {
    for (let i = 0; i < 400; i++) {
      if (await holds()) return;
      await pause(50);
    }
    assert.fail(`never: ${what}`);
  };
  /** Waits for the reason, shut all the while. */
  const why = (said) =>
    until(String(said), async () => {
      assert.notEqual((await get('/')).status, 200, `open, although it should say: ${said}`);
      return said.test((await get('/why')).text);
    });
  const open = () => until('open', async () => (await get('/')).status === 200);
  const ask = () => promisify(execFile)(process.execPath, [file('gate.mjs'), 'ask'], { env });

  await why(/reports failures/);
  const shut = await get('/');
  assert.equal(shut.status, 503);
  assert.match(shut.text, /UzLife[\s\S]*supurilmoqda[\s\S]*Город подметают/);
  assert.equal(shut.headers.get('cache-control'), 'no-store', 'the page is not kept in anybody’s place');
  await assert.rejects(ask(), (e) => /reports failures/.test(e.stdout));
  failures = 0;
  await why(/no daily dump/);
  fs.writeFileSync(file('daily/old.dump'), 'x');
  const then = (Date.now() - 27 * 3_600_000) / 1000;
  fs.utimesSync(file('daily/old.dump'), then, then);
  await why(/no daily dump/);
  fs.writeFileSync(file('daily/new.dump'), 'x');
  await why(/tunnel check: one address got 30 lines/);
  fs.rmSync(file('bad'));
  await open();
  assert.equal((await ask()).stdout.trim(), 'open');

  // one failure counted by the server does not close the city for everybody
  failures = 1;
  await pause(1500);
  assert.equal((await get('/')).status, 200);
  gone = true;
  await until('shut, the servers not seen for longer than it waits', async () => (await get('/')).status === 503);
  await assert.rejects(ask(), (e) => /do not answer/.test(e.stdout));
  gone = false;
  await open();
  assert.equal(gate.exitCode, null);
});
