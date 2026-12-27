// The gate of the public way in: shut at every start, open only when the servers answer, a dump is fresh and the
// address check passes.
//   node --test deploy/gate.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';

test('the gate shuts first and opens only when everything passes, saying what keeps it shut', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-gate-'));
  const file = (name) => path.join(dir, name);
  for (const folder of ['gate', 'daily']) fs.mkdirSync(file(folder));
  fs.copyFileSync(path.join(import.meta.dirname, 'gate.mjs'), file('gate.mjs'));
  // the address check beside it: a stand-in that fails while `bad` is there
  fs.writeFileSync(
    file('addresses.mjs'),
    "import fs from 'node:fs';\nif (fs.existsSync(new URL('bad', import.meta.url))) { console.log('one address got 30 lines'); process.exitCode = 1; }\n",
  );
  fs.writeFileSync(file('bad'), '');
  fs.writeFileSync(file('gate/open'), 'left from before');
  let failures = 2;
  const site = http.createServer((req, res) => res.end(req.url === '/health/game' ? `{"failures":${failures}}` : ''));
  await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
  const env = {
    ...process.env,
    GATE_SITE: `http://127.0.0.1:${site.address().port}`,
    GATE_DIR: file('gate'),
    GATE_DAILY: file('daily'),
    GATE_RETRY_MS: '50',
  };
  const gate = spawn(process.execPath, [file('gate.mjs')], { env, stdio: 'ignore' });
  t.after(async () => {
    const gone = new Promise((ok) => gate.once('exit', ok));
    if (gate.kill()) await gone;
    site.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const open = () => fs.existsSync(file('gate/open'));
  const until = async (what, holds) => {
    for (let i = 0; i < 400; i++) {
      if (holds()) return;
      await pause(50);
    }
    assert.fail(`never: ${what}`);
  };
  const why = (said) =>
    until(String(said), () => {
      assert.ok(!open(), `open, although it should say: ${said}`);
      return fs.existsSync(file('gate/why')) && said.test(fs.readFileSync(file('gate/why'), 'utf8'));
    });

  // the mark of before is gone at the start, before anything is asked
  await until('the old mark is removed', () => !open());
  await why(/reports failures/);
  failures = 0;
  await why(/no daily dump/);
  fs.writeFileSync(file('daily/old.dump'), 'x');
  const then = (Date.now() - 27 * 3_600_000) / 1000;
  fs.utimesSync(file('daily/old.dump'), then, then);
  await why(/no daily dump/);
  fs.writeFileSync(file('daily/new.dump'), 'x');
  await why(/tunnel check: one address got 30 lines/);
  fs.rmSync(file('bad'));
  await until('open', open);
  assert.ok(!fs.existsSync(file('gate/why')));
  await pause(300);
  assert.equal(gate.exitCode, null, 'it stays: ended, it would be restarted and shut the way in');
});
