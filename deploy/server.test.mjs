// The order of an update and a rollback, with docker, curl and python replaced by stand-ins that write down their calls.
//   node --test deploy/server.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const script = path.join(import.meta.dirname, 'server.sh');
const unix = (p) => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);

function server(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-deploy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const log = unix(path.join(dir, 'calls'));
  // "bad" lists the tags whose health check fails.
  stub(
    'docker',
    `echo "docker $*" >> ${log}
case "$1 $2" in
  "inspect -f") cat ${unix(dir)}/running 2>/dev/null ;;
esac
for a in "$@"; do case "$a" in uz3d-app:*) [ "$1" = run ] && echo "\${a#uz3d-app:}" > ${unix(dir)}/running ;; esac; done
exit 0`,
  );
  // Signing in as a browser does also needs the account service to know the page's address.
  stub(
    'curl',
    `echo "curl $*" >> ${log}
grep -qx "$(cat ${unix(dir)}/running)" ${unix(dir)}/bad 2>/dev/null && exit 22
case "$*" in *"-X POST"*) grep -q API_CORS_ORIGINS api.env || exit 22 ;; esac
echo '{"failures":0}'`,
  );
  stub('python3', `echo "migrate $*" >> ${log}`);
  stub('ip', 'echo "1.1.1.1 via 192.0.2.1 dev eth0 src 192.0.2.2 uid 1000"');
  stub('sleep', 'exit 0');
  const base = path.join(dir, 'uz3d');
  /** The deploy script a version carries, when it is not the one in the repository. */
  const changed = new Map();
  const version = (tag, change) => changed.set(tag, change(fs.readFileSync(script, 'utf8')));
  const run = (...args) => {
    // as staging.mjs does: an update runs the script it brought, everything else the one the server keeps
    let file = path.join(base, 'server.sh');
    if (args[0] === 'up') {
      file = path.join(base, 'src', args[1], 'deploy/server.sh');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, changed.get(args[1]) ?? fs.readFileSync(script, 'utf8'));
    }
    const r = spawnSync('sh', ['-c', `PATH="${unix(bin)}:$PATH" sh "$0" "$@"`, unix(file), ...args], {
      env: { ...process.env, UZ3D_DIR: unix(base), UZ3D_HEALTH_TRIES: '2' },
      encoding: 'utf8',
    });
    return { code: r.status, text: r.stdout + r.stderr };
  };
  const read = (file) => {
    try {
      return fs.readFileSync(path.join(base, file), 'utf8').trim();
    } catch {
      return '';
    }
  };
  const bad = (tag) => fs.appendFileSync(path.join(dir, 'bad'), `${tag}\n`);
  const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8');
  const running = () => fs.readFileSync(path.join(dir, 'running'), 'utf8').trim();
  return { run, read, bad, calls, running, version };
}

test('an update keeps the one before it, and a rollback swaps the two', (t) => {
  const s = server(t);
  assert.equal(s.run('up', 'aaa').code, 0);
  assert.equal(s.run('up', 'bbb').code, 0);
  assert.deepEqual([s.read('current'), s.read('previous'), s.running()], ['bbb', 'aaa', 'bbb']);
  assert.equal(s.run('rollback').code, 0);
  assert.deepEqual([s.read('current'), s.read('previous'), s.running()], ['aaa', 'bbb', 'aaa']);
});

test('an update that does not answer is taken back, and the command fails', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.bad('bbb');
  const r = s.run('up', 'bbb');
  assert.equal(r.code, 1, r.text);
  assert.deepEqual([s.read('current'), s.running()], ['aaa', 'aaa']);
});

test('a version whose own script is at fault is undone with the script of the version before', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.version('bbb', (text) => text.replace(' "API_CORS_ORIGINS=$url"', ''));
  const r = s.run('up', 'bbb');
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /back on aaa/);
  assert.doesNotMatch(r.text, /either/);
  assert.match(s.read('api.env'), /API_CORS_ORIGINS/);
});

test('the database is saved before it is changed, and only our containers are touched', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const calls = s.calls();
  const saved = calls.indexOf('pg_dump');
  assert.ok(saved >= 0 && saved < calls.indexOf('migrate '), calls);
  const named = [
    ...[...calls.matchAll(/docker (?:rm -f|stop|start) (.+)/g)].flatMap((m) => m[1].split(' ')),
    ...[...calls.matchAll(/--name (\S+)/g)].map((m) => m[1]),
  ];
  assert.ok(named.length > 5, calls);
  assert.deepEqual(
    named.filter((name) => !name.startsWith('uz3d-')),
    [],
  );
  assert.match(calls, /--publish 192\.0\.2\.2:8480:80/);
});

test('healthy means a browser can sign in: the account service is told the page’s address', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  assert.match(s.read('api.env'), /^API_CORS_ORIGINS=http:\/\/192\.0\.2\.2:8480$/m);
  assert.match(
    s.calls(),
    /curl .*-X POST -H Origin: http:\/\/192\.0\.2\.2:8480 http:\/\/192\.0\.2\.2:8480\/api\/auth\/guest/,
  );
});

test('a rollback with nothing to go back to says so and changes nothing', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const r = s.run('rollback');
  assert.equal(r.code, 1);
  assert.match(r.text, /nothing to go back to/);
  assert.equal(s.read('current'), 'aaa');
});
