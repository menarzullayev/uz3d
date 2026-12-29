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
for a in "$@"; do case "$a" in uz3d-app:*) if [ "$1" = run ]; then
  grep -qx "\${a#uz3d-app:}" ${unix(dir)}/no-start 2>/dev/null && exit 125
  echo "\${a#uz3d-app:}" > ${unix(dir)}/running
fi ;; esac; done
case "$*" in
  *"exec uz3d-db pg_dump"*) [ -f ${unix(dir)}/no-dump ] && { echo half; exit 1; }; echo dump ;;
  # the check of a server's login: what the container would run is run here, with the psql below
  "run --rm --network uz3d-int --env-file "*) export "$(grep '^DATABASE_URL=' "$6")"; sh -c "\${12}"; exit ;;
  # as with no such container; a stand-in can also be told to fail the address check or the second network
  "stop "*uz3d-tunnel*) exit 1 ;;
  "run --rm -i "*) [ -f ${unix(dir)}/bad-addresses ] && exit 1 ;;
  "network connect uz3d-edge uz3d-tunnel") [ -f ${unix(dir)}/no-connect ] && exit 1 ;;
  "create --name uz3d-weather "*) [ -f ${unix(dir)}/no-weather ] && exit 1 ;;
  "network inspect uz3d-air") exit 1 ;; # so that how it is made is seen
  "rm -f -v uz3d-tunnel") [ -f ${unix(dir)}/no-remove ] && exit 1
    rm -f ${unix(dir)}/tunnel-up
    [ -f ${unix(dir)}/off-early ] && { rm ${unix(dir)}/off-early; touch tunnel-off; } ;;
  # as if "tunnel off" came from elsewhere at that very moment
  "start uz3d-tunnel") touch ${unix(dir)}/tunnel-up
    [ -f ${unix(dir)}/off-meanwhile ] && touch tunnel-off ;;
  *".State.Status}} uz3d-tunnel") [ -f ${unix(dir)}/crashing ] && { echo restarting; exit 0; }
    [ -f ${unix(dir)}/tunnel-up ] && echo running ;;
  # what the gate says: open, or what keeps it shut
  "exec uz3d-gate node /deploy/gate.mjs ask") [ -f ${unix(dir)}/shut ] && { echo "tunnel check: nope"; exit 1; }
    echo open ;;
  "exec uz3d-tunnel cloudflared tunnel --metrics localhost:2000 ready") [ -f ${unix(dir)}/unreached ] && exit 1 ;;
  "logs uz3d-game") echo "traffic: 200 cars"; cat ${unix(dir)}/said 2>/dev/null ;;
  # a dump that does not restore, anywhere or only into the running database
  *"uz3d-drill pg_restore"*) grep -q broken && exit 1 ;;
  *"uz3d-db pg_restore"*) grep -q sick && exit 1 ;;
  *"uz3d-drill psql"*) echo "6 migrations, $(cat ${unix(dir)}/accounts 2>/dev/null || echo 20) accounts, $(cat ${unix(dir)}/accounts 2>/dev/null || echo 20) kept, 20 players" ;;
  *"container inspect uz3d-db"*) [ -f ${unix(dir)}/no-container ] && exit 1 ;;
  *"SecurityOpt}} uz3d-db") [ -f ${unix(dir)}/old-db ] && echo '[]' ;;
  # how many accounts the running database has
  *"exec uz3d-db psql"*) cat ${unix(dir)}/live 2>/dev/null || echo 20 ;;
  # what is sent to the database by stdin is written down too
  *"exec -i uz3d-db psql"*) cat >> ${log} ;;
esac
exit 0`,
  );
  // the superuser says so, as the database would; who asked, and with what password, is noted apart from the commands
  stub(
    'psql',
    `echo "psql $*" >> ${log}
echo "$PGUSER $PGPASSWORD" >> ${unix(dir)}/asked
[ "$PGUSER" = postgres ] && echo t || echo f`,
  );
  // Signing in as a browser does also needs the account service to know the page's address.
  stub(
    'curl',
    `echo "curl $*" >> ${log}
grep -qx "$(cat ${unix(dir)}/running)" ${unix(dir)}/bad 2>/dev/null && exit 22
case "$*" in *"-X POST"*) grep -q API_CORS_ORIGINS api.env || exit 22 ;; esac
case "$*" in *"-o /dev/null"*) ;; *) echo '{"players":3,"tickMs":1.5,"failures":0}' ;; esac`,
  );
  // `newer-tables`: the database has what this code does not know. `bad-migrate`: a migration that fails.
  stub(
    'python3',
    `case "$1" in */publish.py) echo "pack $*" >> ${log}; [ -f ${unix(dir)}/no-pack ] && exit 1; exit 0 ;; esac
echo "migrate $*" >> ${log}
[ -f ${unix(dir)}/newer-tables ] && { echo "ERROR:  the database has a migration this checkout does not know"; exit 1; }
[ -f ${unix(dir)}/bad-migrate ] && { echo "ERROR:  relation already exists"; exit 1; }
exit 0`,
  );
  stub('ip', `[ -f ${unix(dir)}/no-network ] || echo "1.1.1.1 via 192.0.2.1 dev eth0 src 192.0.2.2 uid 1000"`);
  stub('sleep', 'exit 0');
  stub('touch', `[ -f ${unix(dir)}/full-disk ] && exit 1; exec /usr/bin/touch "$@"`);
  stub('mv', `case "$2" in */daily/kept) [ -f ${unix(dir)}/no-count ] && exit 1 ;; esac; exec /usr/bin/mv "$@"`);
  const base = path.join(dir, 'uz3d');
  /** The deploy script a version carries, when it is not the one in the repository. */
  const changed = new Map();
  const version = (tag, change) => changed.set(tag, change(fs.readFileSync(script, 'utf8')));
  const fed = (input, ...args) => {
    // as staging.mjs does: an update runs the script it brought, everything else the one the server keeps
    let file = path.join(base, 'server.sh');
    if (args[0] === 'up') {
      file = path.join(base, 'src', args[1], 'deploy/server.sh');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, changed.get(args[1]) ?? fs.readFileSync(script, 'utf8'));
    }
    // by a relative path, from the directory above, as `ssh server sh uz3d/server.sh` does
    const from = unix(path.relative(dir, file));
    const r = spawnSync('sh', ['-c', `PATH="${unix(bin)}:$PATH" sh "$0" "$@"`, from, ...args], {
      cwd: dir,
      env: { ...process.env, UZ3D_DIR: unix(base), UZ3D_HEALTH_TRIES: '2' },
      encoding: 'utf8',
      input,
    });
    return { code: r.status, text: r.stdout + r.stderr };
  };
  const run = (...args) => fed('', ...args);
  const read = (file) => {
    try {
      return fs.readFileSync(path.join(base, file), 'utf8').trim();
    } catch {
      return '';
    }
  };
  const bad = (tag) => fs.appendFileSync(path.join(dir, 'bad'), `${tag}\n`);
  /** Makes a stand-in fail: `no-start <tag>`, `no-dump`, `no-network`. */
  const make = (what, line = '') => fs.appendFileSync(path.join(dir, what), `${line}\n`);
  const dumps = () => fs.readdirSync(path.join(base, 'dumps')).filter((f) => f.endsWith('.dump'));
  const calls = () => fs.readFileSync(path.join(dir, 'calls'), 'utf8');
  const running = () => fs.readFileSync(path.join(dir, 'running'), 'utf8').trim();
  const file = (name) => path.join(base, name);
  /** The shell text of the backup container's loop, run here once: its sleep ends it. */
  const backupLoop = (folder) => {
    const loop = /daily='([^']*)'/.exec(fs.readFileSync(script, 'utf8'))[1].replaceAll('/daily', unix(folder));
    // only the loop's own ten minutes end it: it also sleeps while it waits for the database
    stub('sleep', '[ "$1" != 600 ] || kill $PPID');
    // `starting`: how many asks the database leaves unanswered before it is up, as after a restart of the computer
    stub(
      'pg_isready',
      `n=$(cat ${unix(dir)}/pg-asks 2>/dev/null || echo 0); echo $((n + 1)) > ${unix(dir)}/pg-asks
[ $n -ge $(cat ${unix(dir)}/starting 2>/dev/null || echo 0) ]`,
    );
    stub(
      'psql',
      `late=$(cat ${unix(dir)}/starting 2>/dev/null || echo 0)
[ $late -eq 0 ] || [ $(cat ${unix(dir)}/pg-asks 2>/dev/null || echo 0) -gt $late ] || exit 2
cat ${unix(dir)}/live 2>/dev/null || echo 20`,
    );
    stub('pg_dump', `echo loop-dump >> ${log}; [ -f ${unix(dir)}/no-dump ] && exit 1; echo dump`);
    spawnSync('sh', ['-c', `PATH="${unix(bin)}:$PATH" sh -c "$0"`, loop], { cwd: dir });
    stub('sleep', 'exit 0');
  };
  /** Runs the script while somebody else holds its lock. */
  const locked = (...args) =>
    // with the stand-ins: `tunnel off` runs in spite of the lock, and must not reach a real docker
    spawnSync('sh', ['-c', `PATH="${unix(bin)}:$PATH" exec flock uz3d/lock sh uz3d/server.sh "$@"`, 'sh', ...args], {
      cwd: dir,
      env: { ...process.env, UZ3D_DIR: unix(base) },
      encoding: 'utf8',
    });
  /** How many accounts a dump holds, as the drill finds them. */
  const holds = (n) => fs.writeFileSync(path.join(dir, 'accounts'), `${n}\n`);
  /** How many accounts the running database has. */
  const has = (n) => fs.writeFileSync(path.join(dir, 'live'), `${n}\n`);
  /** The database answers only after this many asks of the backup loop. */
  const starting = (n) => {
    fs.rmSync(path.join(dir, 'pg-asks'), { force: true });
    fs.writeFileSync(path.join(dir, 'starting'), `${n}\n`);
  };
  return { run, fed, read, bad, calls, running, version, make, holds, has, starting, dumps, file, backupLoop, locked };
}

test('an update packs the models already there, and is not undone when that fails', (t) => {
  const s = server(t);
  // the version's own publish.py; `tidy` removes the folders of versions that are not kept
  const up = (tag, script = "if sys.argv[1] == '--pack':\n") => {
    keep(s, `src/${tag}/deploy/publish.py`, script);
    return s.run('up', tag);
  };
  assert.equal(up('aaa').code, 0);
  assert.match(s.calls(), /pack src\/aaa\/deploy\/publish\.py --pack aktivlar/);
  s.make('no-pack');
  const r = up('bbb');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /the models are not all packed/);
  assert.equal(s.read('current'), 'bbb');
  // a publish.py from before packing would take the folder for an upload, and empty it
  assert.equal(up('ccc', 'base, new = sys.argv[1], sys.argv[2]\n').code, 0);
  assert.doesNotMatch(s.calls(), /pack src\/ccc/);
});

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
  for (const line of ['the traffic has failed: no room', 'feature traffic failed: out of memory', 'port 4500'])
    s.make('said', line);
  const r = s.run('up', 'bbb');
  assert.equal(r.code, 1, r.text);
  assert.deepEqual([s.read('current'), s.running()], ['aaa', 'aaa']);
  // the game's last failure is the last line of all
  assert.match(r.text.trimEnd().split('\n').at(-1), /^bbb did not go up: feature traffic failed: out of memory$/);
});

test('the game gets the real weather through a fetcher of its own, and never a way out', (t) => {
  const s = server(t);
  keep(s, 'src/aaa/deploy/weather.mjs', 'x');
  s.run('up', 'aaa');
  const calls = s.calls();
  assert.match(
    calls,
    /docker create --name uz3d-weather .*--network uz3d-out --dns 1\.1\.1\.1 .* node \/deploy\/weather\.mjs/,
  );
  assert.match(calls, /docker network create --internal uz3d-air/);
  assert.match(
    calls,
    /network connect uz3d-air uz3d-weather\n[\s\S]*start uz3d-weather\n[\s\S]*connect uz3d-air uz3d-game\n/,
  );
  assert.doesNotMatch(
    calls,
    /uz3d-(game .*--network uz3d-out|weather .*--network uz3d-int)|connect uz3d-(out|int) uz3d-(game|weather)/,
  );
  assert.match(s.read('game.env'), /^GAME_WEATHER_URL=http:\/\/uz3d-weather:8080\/$/m);
  // without the fetcher the game goes by its own weather: the update is not undone
  s.make('no-weather');
  keep(s, 'src/bbb/deploy/weather.mjs', 'x'); // an update tidies away the folders it does not keep
  const r = s.run('up', 'bbb');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /no real weather/);
  assert.equal(s.read('current'), 'bbb');
  // a version from before the fetcher gets none, rather than a container that fails over and over
  const mark = s.calls().length;
  s.run('up', 'ccc');
  assert.doesNotMatch(s.calls().slice(mark), /name uz3d-weather/);
});

test('the game server and the load run get the memory the whole city needs', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.run('load', '5');
  const calls = s.calls();
  assert.match(calls, /docker run -d --name uz3d-game .*--memory 5g .* node --max-old-space-size=2560 apps/);
  assert.match(calls, /docker run --rm --name uz3d-load .*--memory 5g .*--env NODE_OPTIONS=--max-old-space-size=2560 /);
});

test('a version whose own script is at fault is undone with the script of the version before', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.version('bbb', (text) => text.replace(/ "API_CORS_ORIGINS=[^"]*"/, ''));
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
    ...[...calls.matchAll(/docker (?:rm -f(?: -v)?|stop|start) (.+)/g)].flatMap((m) => m[1].split(' ')),
    ...[...calls.matchAll(/--name (\S+)/g)].map((m) => m[1]),
  ];
  assert.ok(named.length > 5, calls);
  assert.deepEqual(
    named.filter((name) => !name.startsWith('uz3d-')),
    [],
  );
  assert.match(calls, /--publish 192\.0\.2\.2:8480:80/);
});

test('each server logs in to the database as its own role, with a password new at every update', (t) => {
  const s = server(t);
  // a server set up before there were roles: its file has no passwords for them
  fs.mkdirSync(s.file('.'), { recursive: true });
  fs.writeFileSync(s.file('secrets'), 'password=old\nprivate=k\npublic=p\n');
  const of = (name) => new RegExp(`^${name}=([0-9a-f]{48})$`, 'm').exec(s.read('secrets'))[1];
  const passwords = () => [of('api_password'), of('game_password')];
  const used = () => {
    const [api, game] = passwords();
    assert.notEqual(api, game);
    assert.match(s.read('api.env'), new RegExp(`^DATABASE_URL=postgres://uz3d_api:${api}@uz3d-db:5432/uz3d$`, 'm'));
    assert.match(s.read('game.env'), new RegExp(`^DATABASE_URL=postgres://uz3d_game:${game}@uz3d-db:5432/uz3d$`, 'm'));
    assert.match(s.calls(), new RegExp(`^alter role uz3d_api login password '${api}';$`, 'm'));
    assert.match(s.calls(), new RegExp(`^alter role uz3d_game login password '${game}';$`, 'm'));
    assert.doesNotMatch(s.calls(), new RegExp(`^(docker|psql) .*(${api}|${game})`, 'm'), 'no password in a command');
    const asked = s.read('../asked');
    assert.match(asked, new RegExp(`^uz3d_api ${api}$`, 'm'), 'checked with the login the server will use');
    assert.match(asked, new RegExp(`^uz3d_game ${game}$`, 'm'));
    return [api, game];
  };
  assert.equal(s.run('up', 'aaa').code, 0);
  const first = used();
  assert.equal(s.run('up', 'bbb').code, 0);
  const second = used();
  assert.ok(!second.includes(first[0]) && !second.includes(first[1]), 'anew each time');
  assert.equal(s.read('secrets').match(/_password=/g).length, 2, 'the old ones are not left in the file');
  assert.match(s.read('secrets'), /^password=old$/m, 'what was there stays');
  assert.equal(s.run('rollback').code, 0, 'a rollback logs in with the passwords of the last update');
  assert.deepEqual(passwords(), second);
});

test('a server is not started when it would log in to the database as the superuser', (t) => {
  const s = server(t);
  assert.equal(s.run('up', 'aaa').code, 0);
  for (const [tag, line] of [
    ['bbb', 'uz3d_game:$game_password'],
    ['ccc', 'uz3d_api:$api_password'],
  ]) {
    s.version(tag, (sh) => sh.replace(line, 'postgres:$password'));
    const r = s.run('up', tag);
    assert.notEqual(r.code, 0);
    assert.match(r.text, /superuser/);
    assert.deepEqual([s.read('current'), s.running()], ['aaa', 'aaa']);
  }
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

test('a version whose containers cannot even be made is undone too', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.make('no-start', 'bbb');
  const r = s.run('up', 'bbb');
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /back on aaa/);
  assert.deepEqual([s.read('current'), s.running()], ['aaa', 'aaa']);
});

test('a rollback to a version that no longer answers leaves the one that was running', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.run('up', 'bbb');
  s.bad('aaa');
  const r = s.run('rollback');
  assert.equal(r.code, 1, r.text);
  assert.deepEqual([s.read('current'), s.running()], ['bbb', 'bbb']);
});

test('a rollback starts the database first, which `down` or a reboot after it leaves stopped', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  s.run('up', 'bbb');
  s.run('down');
  const before = s.calls().length;
  assert.equal(s.run('rollback').code, 0);
  assert.match(s.calls().slice(before), /docker start uz3d-db/);
  // the volume has the same name as the container, so only a container may answer
  assert.match(s.calls(), /docker container inspect uz3d-db/);
});

test('a first update that fails leaves nothing published', (t) => {
  const s = server(t);
  s.bad('aaa');
  assert.equal(s.run('up', 'aaa').code, 1);
  assert.match(
    s
      .calls()
      .trim()
      .split('\n')
      .filter((l) => l.startsWith('docker rm -f'))
      .at(-1),
    /uz3d-web/,
  );
  assert.doesNotMatch(s.calls().split('docker rm -f').at(-1), /docker (run -d|start uz3d-web)/);
});

test('a dump that failed is not kept and stops the update before the database is changed', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const kept = s.dumps().length;
  s.make('no-dump');
  const before = s.calls().length;
  assert.notEqual(s.run('up', 'bbb').code, 0);
  assert.doesNotMatch(s.calls().slice(before), /migrate /);
  assert.equal(s.dumps().length, kept);
});

test('without a network address nothing is published on every interface', (t) => {
  const s = server(t);
  s.make('no-network');
  const r = s.run('up', 'aaa');
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /no network address/);
});

test('a load run says which version it measured, and passes its failure on', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const fine = s.run('load', '5');
  assert.equal(fine.code, 0, fine.text);
  assert.match(fine.text, /version aaa/);
  s.make('no-start', 'aaa');
  const failed = s.run('load', '5');
  assert.notEqual(failed.code, 0);
  assert.match(failed.text, /version aaa/);
});

test('a rollback with nothing to go back to says so and changes nothing', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const r = s.run('rollback');
  assert.equal(r.code, 1);
  assert.match(r.text, /nothing to go back to/);
  assert.equal(s.read('current'), 'aaa');
});

/** A dump file as the server keeps them. */
function keep(s, name, content = 'dump') {
  fs.mkdirSync(path.dirname(s.file(name)), { recursive: true });
  fs.writeFileSync(s.file(name), content);
}
const after = (text, mark) => text.slice(text.indexOf(mark));

test('an update starts the daily backup, and a backup by hand is whole or not there', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  // made anew by every update: the one already there would keep the old rule for ever
  assert.match(
    s.calls(),
    /docker rm -f -v uz3d-backup[\s\S]*docker run -d --name uz3d-backup .*--restart unless-stopped/,
  );
  // a flood of guests who never play must not be counted: they are swept away, and the count would halve
  assert.match(s.calls(), /--env KEPT=select count[\s\S]{0,200}a\.state <> 'guest' or p\.last_position is not null/);
  assert.match(s.calls(), /docker create --name uz3d-web .*--security-opt no-new-privileges/);
  const made = s.run('backup');
  assert.equal(made.code, 0, made.text);
  assert.equal(fs.readdirSync(s.file('daily')).length, 1);
  s.make('no-dump');
  assert.notEqual(s.run('backup').code, 0);
  assert.equal(fs.readdirSync(s.file('daily')).length, 1, 'half a dump is not kept');
});

test('the drill restores into a database of its own, with no network, and fails on a broken dump', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/1.dump');
  const good = s.run('drill');
  assert.equal(good.code, 0, good.text);
  assert.match(s.calls(), /docker run -d --name uz3d-drill --network none/);
  assert.match(after(s.calls(), 'uz3d-drill pg_restore'), /docker rm -f -v uz3d-drill/, 'nothing is left behind');
  keep(s, 'daily/2.dump', 'broken');
  const bad = s.run('drill', 'daily/2.dump');
  assert.notEqual(bad.code, 0, bad.text);
  assert.doesNotMatch(s.calls(), /uz3d-db (dropdb|pg_restore)/, 'the running database is not touched');
});

test('a restore tries the dump first, saves what is there, and puts it back if the restore fails', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/broken.dump', 'broken');
  assert.notEqual(s.run('restore', 'daily/broken.dump').code, 0);
  assert.doesNotMatch(s.calls(), /dropdb/);
  assert.notEqual(s.run('restore').code, 0, 'which dump is never guessed');

  keep(s, 'daily/good.dump');
  const good = s.run('restore', 'daily/good.dump');
  assert.equal(good.code, 0, good.text);
  assert.match(good.text, /restored daily\/good\.dump; what was there before is in dumps\//);
  const calls = after(s.calls(), 'uz3d-drill pg_restore');
  const order = [
    'exec uz3d-db pg_dump',
    'docker stop uz3d-web uz3d-api uz3d-game',
    'createdb -U postgres -T template0 uz3d_new',
    'uz3d-db pg_restore -U postgres -d uz3d_new',
    'up -- docker exec -i uz3d-db psql -U postgres -d uz3d_new',
    'alter database uz3d_new rename to uz3d',
    'docker start uz3d-backup',
    'name uz3d-game',
  ];
  const at = order.map((mark) => calls.indexOf(mark));
  assert.ok(
    at.every((n, i) => n >= 0 && (!i || n > at[i - 1])),
    `${order.join(' < ')}: ${at}`,
  );
  assert.equal(s.dumps().filter((f) => f.includes('before-restore')).length, 1);
  assert.doesNotMatch(s.calls(), /dropdb .*uz3d$/m, 'the database that runs is never dropped');

  // passes the drill, fails on the running database
  keep(s, 'daily/sick.dump', 'sick');
  const before = s.calls().length;
  const sick = s.run('restore', 'daily/sick.dump');
  assert.notEqual(sick.code, 0, sick.text);
  assert.match(sick.text, /daily\/sick\.dump could not be restored: the database is as it was/);
  assert.doesNotMatch(s.calls().slice(before), /rename to/);
});

const daysAgo = (file, days) => fs.utimesSync(file, new Date(), new Date(Date.now() - days * 86_400_000));

test('the drill looks at the newest daily dump, and an old one is a failure', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/old.dump');
  daysAgo(s.file('daily/old.dump'), 27 / 24);
  // a newer one from an update must not stand in for the daily backup that stopped
  keep(s, 'dumps/fresh.dump');
  const r = s.run('drill');
  assert.notEqual(r.code, 0, r.text);
  assert.match(r.text, /older than 26 hours/);
});

test('dumps are removed by their age, not by their number, and only after a good one', (t) => {
  const s = server(t);
  const folder = s.file('daily');
  for (let i = 0; i < 20; i++) {
    keep(s, `daily/recent-${i}.dump`);
    daysAgo(s.file(`daily/recent-${i}.dump`), 2);
  }
  keep(s, 'daily/cut-short.dump.part');
  keep(s, 'daily/ancient.dump');
  daysAgo(s.file('daily/ancient.dump'), 20);
  s.make('no-dump');
  s.backupLoop(folder);
  assert.ok(fs.existsSync(s.file('daily/ancient.dump')), 'nothing is removed while no dump can be made');
  fs.rmSync(path.join(s.file('..'), 'no-dump'));
  s.backupLoop(folder);
  const left = fs.readdirSync(folder);
  assert.ok(!left.includes('ancient.dump'), left.join());
  assert.equal(left.length, 22, '20 recent ones, the new one and the count, no half dump');
  const dumped = () => s.calls().split('loop-dump').length;
  const before = dumped();
  s.backupLoop(folder);
  assert.equal(dumped(), before, 'one a day: a restart of the container does not make another');
});

test('a restore goes on over tables newer than the code, and stops early at a migration that fails', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/good.dump');
  s.make('bad-migrate');
  const bad = s.run('restore', 'daily/good.dump');
  assert.notEqual(bad.code, 0, bad.text);
  assert.doesNotMatch(s.calls(), /dropdb/, 'tried on the throw-away database first');
  fs.rmSync(path.join(s.file('..'), 'bad-migrate'));
  s.make('newer-tables');
  const newer = s.run('restore', 'daily/good.dump');
  assert.equal(newer.code, 0, newer.text);
});

test('a database that cannot be dumped can still be restored, when that is said', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/good.dump');
  s.make('no-dump');
  assert.notEqual(s.run('restore', 'daily/good.dump').code, 0);
  assert.doesNotMatch(s.calls(), /dropdb/);
  const r = s.run('restore', 'daily/good.dump', '--no-safety');
  assert.equal(r.code, 0, r.text);
});

test('one run at a time: a second restore, drill or update is turned away', (t) => {
  if (spawnSync('flock', ['--version']).status !== 0) return t.skip('no flock here; CI and the server have it');
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/good.dump');
  // closing the way in is never made to wait
  assert.equal(s.locked('tunnel', 'off').status, 0);
  for (const args of [['drill'], ['restore', 'daily/good.dump'], ['backup'], ['rollback']]) {
    const r = s.locked(...args);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stdout + r.stderr, /another run/);
  }
});

const TUNNEL = '6f9a2b10-0000-4000-8000-000000000001';
const KEY = JSON.stringify({ AccountTag: 'a', TunnelSecret: 's3cret', TunnelID: TUNNEL });

/** What the version that runs needs for a tunnel: the address check, the gate, the key, the address and adults only. */
function tunnelReady(s) {
  for (const name of ['addresses.mjs', 'gate.mjs']) keep(s, `src/aaa/deploy/${name}`, 'x');
  keep(s, 'adults-only');
  keep(s, 'daily/1.dump');
  keep(s, 'tunnel.json', KEY);
  keep(s, 'public-url', 'https://example.org\n');
}

test('the tunnel is off unless it is turned on, and is not turned on before it is safe', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  assert.doesNotMatch(s.calls(), /--name uz3d-tunnel/);
  const refused = (why) => {
    const r = s.run('tunnel', 'on');
    assert.notEqual(r.code, 0, r.text);
    assert.match(r.text, why);
    assert.doesNotMatch(s.calls(), /uz3d-tunnel tunnel|create --name uz3d-tunnel/);
  };
  refused(/adults only/);
  keep(s, 'adults-only');
  refused(/tunnel key/);
  tunnelReady(s);
  daysAgo(s.file('daily/1.dump'), 5);
  refused(/older than 26 hours/);
});

test('the tunnel reaches the site from inside only, the account server learns the public address, down stops it', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  tunnelReady(s);
  const r = s.run('tunnel', 'on');
  assert.equal(r.code, 0, r.text);
  const [run] = s.calls().match(/docker create --name uz3d-tunnel .*/);
  assert.match(run, /--dns 1\.1\.1\.1 --dns 8\.8\.8\.8/, 'it does not hang on whom this computer asks for names');
  assert.doesNotMatch(run, /--publish|s3cret/, 'no port is opened, and the key is not on the command line');
  assert.match(
    run,
    /--user \d+:\d+ .*tunnel-config\.yml:\/etc\/cloudflared\/config\.yml:ro .*tunnel\.json:\/etc\/cloudflared\/tunnel\.json:ro /,
  );
  assert.match(run, /tunnel --no-autoupdate --config \/etc\/cloudflared\/config\.yml --metrics localhost:2000 run$/);
  assert.equal(
    s.read('tunnel-config.yml'),
    [
      `tunnel: ${TUNNEL}`,
      'credentials-file: /etc/cloudflared/tunnel.json',
      'ingress:',
      '  - hostname: example.org',
      '    service: http://uz3d-web:81',
      '  - service: http_status:404',
    ].join('\n'),
    'the route is the script’s own, and there is no other',
  );
  assert.match(s.calls(), /docker network connect uz3d-edge uz3d-web/);
  assert.match(s.calls(), /docker network connect uz3d-edge uz3d-tunnel/);
  assert.doesNotMatch(s.calls(), /uz3d-int uz3d-tunnel/, 'no way from the tunnel to the database or past the proxy');
  assert.match(run, /--restart unless-stopped /, 'it comes back by itself: the gate decides what it may show');
  for (const line of s
    .calls()
    .split('\n')
    .filter((l) => l.includes('tunnel.json')))
    assert.match(line, /^docker create --name uz3d-tunnel /, 'the key is mounted into the tunnel alone');
  const [gate] = s.calls().match(/docker run -d --name uz3d-gate .*/);
  assert.match(gate, /--restart unless-stopped --network uz3d-int /);
  assert.match(gate, /\/daily:\/daily:ro .*\/src\/aaa\/deploy:\/deploy:ro uz3d-app:aaa node \/deploy\/gate\.mjs/);
  assert.doesNotMatch(gate, /--publish|docker\.sock/);
  assert.match(s.read('api.env'), /^API_GUEST_LIMIT=200$/m, 'hundreds of phones share one address of a provider');
  assert.match(s.read('api.env'), /^API_CORS_ORIGINS=http:\/\/192\.0\.2\.2:8480,https:\/\/example\.org$/m);
  assert.match(s.calls(), /node --input-type=module -/, 'the addresses are checked first');
  const down = s.run('down');
  assert.equal(down.code, 0, down.text);
  assert.match(after(s.calls(), 'docker start uz3d-tunnel'), /docker rm -f -v uz3d-tunnel/);
  assert.equal(s.run('tunnel', 'off').code, 0);
});

test('nothing leaves a tunnel running that was not checked: not a failed `on`, not an update', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  tunnelReady(s);
  const since = () => s.calls().slice(mark);
  let mark = s.calls().length;
  // the checks fail: a tunnel that was already on must not stay
  s.make('bad-addresses');
  assert.notEqual(s.run('tunnel', 'on').code, 0);
  assert.match(since(), /^docker rm -f -v uz3d-tunnel/);
  assert.doesNotMatch(since(), /create --name uz3d-tunnel/);
  fs.rmSync(path.join(s.file('..'), 'bad-addresses'));
  // it cannot reach the site: it is not left running with its way out
  s.make('no-connect');
  mark = s.calls().length;
  assert.notEqual(s.run('tunnel', 'on').code, 0);
  assert.doesNotMatch(since(), /docker start uz3d-tunnel/);
  fs.rmSync(path.join(s.file('..'), 'no-connect'));
  mark = s.calls().length;
  assert.equal(s.run('up', 'bbb').code, 0);
  assert.match(since(), /docker rm -f [^\n]*uz3d-tunnel/, 'a new version is public only after `tunnel on` again');
});

test('a tunnel that was turned on comes back after an update and a rollback, checked again; `tunnel off` ends it', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  tunnelReady(s);
  for (const tag of ['bbb', 'ccc'])
    for (const name of ['addresses.mjs', 'gate.mjs']) keep(s, `src/${tag}/deploy/${name}`, 'x');
  let mark = 0;
  const run = (...args) => {
    mark = s.calls().length;
    return s.run(...args);
  };
  const made = () => /create --name uz3d-tunnel/.test(s.calls().slice(mark));
  assert.equal(run('tunnel', 'on').code, 0);
  assert.match(s.read('game.env'), /^GAME_ADULTS_ONLY=1$/m);
  const off = run('adults', 'off');
  assert.notEqual(off.code, 0, 'open to anybody and not adults only');
  assert.match(off.text, /tunnel off/);
  let r = run('up', 'bbb');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /the tunnel is on/);
  assert.ok(made(), 'back after the update');
  assert.match(run('status').text, /takes adults only[\s\S]*the tunnel is on[\s\S]*newest dump: daily[\s\S]*GB free/);
  s.make('shut');
  assert.match(run('status').text, /THE PUBLIC WAY IN IS SHUT: tunnel check: nope/);
  s.make('crashing');
  assert.match(run('status').text, /THE TUNNEL IS OFF/, 'a tunnel that keeps falling over is not on');
  fs.rmSync(path.join(s.file('..'), 'crashing'));
  r = run('tunnel', 'on');
  assert.notEqual(r.code, 0, r.text);
  assert.match(r.text, /the way in stays shut: tunnel check: nope/);
  assert.match(after(s.calls(), 'docker start uz3d-tunnel'), /docker rm -f -v uz3d-tunnel/);
  assert.match(run('status').text, /THE TUNNEL IS OFF, though it was turned on. the way in stays shut/);
  fs.rmSync(path.join(s.file('..'), 'shut'));
  // the program runs and the servers are well, but Cloudflare has no line to it: that is not on
  assert.equal(run('tunnel', 'on').code, 0);
  s.make('unreached');
  assert.match(run('status').text, /THE PUBLIC WAY IN IS SHUT: the tunnel does not reach Cloudflare/);
  r = run('tunnel', 'on');
  assert.notEqual(r.code, 0, r.text);
  assert.match(r.text, /the way in stays shut: the tunnel does not reach Cloudflare/);
  fs.rmSync(path.join(s.file('..'), 'unreached'));
  // the checks do not pass: the update stands, the tunnel is off, and `status` says why
  s.make('bad-addresses');
  r = run('up', 'ccc');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /THE TUNNEL IS OFF/);
  assert.ok(!made());
  assert.match(run('status').text, /THE TUNNEL IS OFF, though it was turned on. .*the tunnel stays off/);
  // and it is tried again the next time the servers are started
  fs.rmSync(path.join(s.file('..'), 'bad-addresses'));
  r = run('rollback');
  assert.equal(r.code, 0, r.text);
  assert.ok(made(), 'back after the rollback');
  // a rollback that does not answer goes back, and the tunnel with it
  s.bad(s.read('previous'));
  r = run('rollback');
  assert.notEqual(r.code, 0, r.text);
  assert.ok(made(), 'back after a rollback that was taken back');
  assert.equal(run('tunnel', 'off').code, 0);
  assert.match(s.calls().slice(mark), /rm -f -v uz3d-gate/);
  assert.equal(run('up', 'bbb').code, 0);
  assert.ok(!made(), 'off by hand stays off');
  assert.doesNotMatch(run('status').text, /TUNNEL|WAY IN/);
  assert.equal(run('adults', 'off').code, 0);
  assert.match(s.read('game.env'), /^GAME_ADULTS_ONLY=0$/m);
});

test('the tunnel’s key comes by stdin and is never printed; anything else is not kept', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  for (const [input, address] of [
    ['-----BEGIN ARGO TUNNEL TOKEN-----\ns3cret\n', 'https://example.org'],
    [KEY, 'http://example.org'],
    [KEY, 'https://example.org/$(id)'],
  ]) {
    const r = s.fed(input, 'tunnel', 'key', address);
    assert.notEqual(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /s3cret/);
    assert.equal(s.read('tunnel.json') + s.read('public-url'), '');
  }
  const r = s.fed(KEY, 'tunnel', 'key', 'https://example.org');
  assert.equal(r.code, 0, r.text);
  assert.doesNotMatch(r.text + s.calls(), /s3cret/);
  assert.equal(s.read('tunnel.json'), KEY);
  assert.equal(s.read('public-url'), 'https://example.org');
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.file('tunnel.json')).mode & 0o077, 0);
  assert.doesNotMatch(s.calls(), /tunnel\.json/, 'keeping the key starts nothing');
  // the next version's page is built with the address
  assert.equal(s.run('up', 'bbb').code, 0);
  assert.match(s.calls(), /docker build --target web .*--build-arg UZ3D_SITE=https:\/\/example\.org /);
});

test('the cars are kept over an update; `now` and `wrong` say how the city is', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  assert.doesNotMatch(s.read('game.env'), /GAME_TRAFFIC/);
  assert.notEqual(s.run('traffic', 'many').code, 0);
  assert.equal(s.run('traffic', '200').code, 0);
  assert.equal(s.run('up', 'bbb').code, 0);
  assert.match(s.read('game.env'), /^GAME_TRAFFIC=200$/m);
  const now = s.run('now');
  assert.equal(now.code, 0, now.text);
  assert.match(now.text, /in the city: 3 · cars: 200 · tick: 1\.5 of 67 ms · .*10 min: 20 kinds · .*start: 0/);
  keep(s, 'daily/1.dump');
  let wrong = s.run('wrong');
  assert.equal(wrong.code, 0, wrong.text);
  assert.equal(wrong.text, '');
  tunnelReady(s);
  for (const name of ['addresses.mjs', 'gate.mjs']) keep(s, `src/bbb/deploy/${name}`, 'x');
  assert.equal(s.run('tunnel', 'on').code, 0);
  s.make('shut');
  wrong = s.run('wrong');
  assert.match(wrong.text, /^THE PUBLIC WAY IN IS SHUT: tunnel check: nope$/m);
});

test('off wins over an on that is still going, and a tunnel that cannot be removed is never called gone', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  assert.match(s.read('api.env'), /^API_GUEST_LIMIT=300$/m);
  tunnelReady(s);
  s.make('off-meanwhile');
  const on = s.run('tunnel', 'on');
  assert.notEqual(on.code, 0, on.text);
  assert.doesNotMatch(on.text, /the tunnel is on/);
  assert.match(after(s.calls(), 'docker start uz3d-tunnel'), /docker rm -f -v uz3d-tunnel/);
  // and as early as the first thing `on` does
  fs.rmSync(path.join(s.file('..'), 'off-meanwhile'));
  s.make('off-early');
  const early = s.run('tunnel', 'on');
  assert.notEqual(early.code, 0, early.text);
  assert.doesNotMatch(early.text, /the tunnel is on/);
  // a full disk: the mark cannot be written, the tunnel is removed all the same, and that is not called done
  s.make('full-disk');
  const before = s.calls().split('docker rm -f -v uz3d-tunnel').length;
  const full = s.run('tunnel', 'off');
  assert.notEqual(full.code, 0, full.text);
  assert.ok(s.calls().split('docker rm -f -v uz3d-tunnel').length > before, full.text);
  assert.doesNotMatch(full.text, /the tunnel is off/);
  fs.rmSync(path.join(s.file('..'), 'full-disk'));
  s.make('no-remove');
  for (const args of [['down'], ['tunnel', 'off']]) {
    const r = s.run(...args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.doesNotMatch(r.text, /stopped;|the tunnel is off/);
  }
  assert.notEqual(s.run('up', 'bbb').code, 0, 'nor is another version put behind it');
});

test('the drill fails on a dump with nobody in it, or with far fewer than the last daily dump held', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/1.dump');
  s.holds(0);
  const nobody = s.run('drill');
  assert.notEqual(nobody.code, 0, nobody.text);
  assert.notEqual(s.run('restore', 'daily/1.dump').code, 0, 'nor is it put back');
  assert.doesNotMatch(s.calls(), /rename to/);
  keep(s, 'daily/kept', '100\n');
  s.holds(49);
  const shrunk = s.run('drill');
  assert.notEqual(shrunk.code, 0, shrunk.text);
  assert.match(shrunk.text, /49 accounts to keep, the last daily dump held 100/);
  assert.equal(s.run('drill', 'daily/1.dump').code, 0, 'a dump named by hand is not compared');
  assert.equal(s.run('restore', 'daily/1.dump').code, 0);
  assert.equal(s.run('drill').code, 0, 'after a restore the count starts again');
});

test('an empty database is not dumped and pushes nothing out, and the daily dump is named by its day', (t) => {
  const s = server(t);
  const folder = s.file('daily');
  keep(s, 'daily/ancient.dump');
  daysAgo(s.file('daily/ancient.dump'), 20);
  s.has(0);
  s.backupLoop(folder);
  assert.deepEqual(fs.readdirSync(folder), ['ancient.dump', 'refused']);
  assert.match(s.read('daily/refused'), /no account to keep/);
  s.has(20);
  s.backupLoop(folder);
  assert.match(fs.readdirSync(folder).sort().join(), /^\d{8}\.dump,kept$/);
  assert.equal(s.read('daily/kept'), '20');
});

test('a dump that is not made is said in capitals, until one is', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const folder = s.file('daily');
  s.has(20);
  s.make('no-dump');
  s.backupLoop(folder);
  const without = s.run('status').text;
  assert.match(without, /NO DAILY DUMP: pg_dump failed/);
  assert.match(without, /NO DAILY DUMP IN THE LAST 26 HOURS/);
  assert.equal(s.run('wrong').text.match(/NO DAILY DUMP/g).length, 2, 'what `staging.mjs daily` shows');
  fs.rmSync(s.file('../no-dump'));
  s.backupLoop(folder);
  assert.doesNotMatch(s.run('status').text, /NO DAILY DUMP/);
  // a disk too full to take the reason leaves the file empty: a refusal all the same
  keep(s, 'daily/refused', '');
  assert.match(s.run('status').text, /NO DAILY DUMP:/);
});

test('the count the script before left is turned into one of accounts to keep, by its own rule', (t) => {
  const s = server(t);
  s.has(20);
  keep(s, 'daily/seen', '30\n');
  s.run('up', 'aaa');
  assert.equal(s.read('daily/kept'), '20');
  assert.ok(!fs.existsSync(s.file('daily/seen')));
  // a database that had lost most of its accounts by the old rule goes on being refused
  fs.rmSync(s.file('daily/kept'));
  keep(s, 'daily/seen', '1000\n');
  s.run('up', 'bbb');
  assert.equal(s.read('daily/kept'), '1000');
});

test('a database made before containers were kept from gaining rights is made again, its volume left', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  assert.doesNotMatch(s.calls(), /docker rm uz3d-db/);
  s.make('old-db');
  s.run('up', 'bbb');
  assert.match(s.calls(), /docker stop -t 60 uz3d-db\ndocker rm uz3d-db\n/);
  assert.doesNotMatch(s.calls(), /docker (rm .*-v .*uz3d-db|volume rm)/);
});

test('no container may gain rights, and no image floats', () => {
  const text = fs.readFileSync(script, 'utf8').replace(/\\\r?\n\s*/g, ' ');
  const started = text.split('\n').filter((line) => !line.trim().startsWith('#') && /docker (run|create) /.test(line));
  assert.ok(started.length >= 10, String(started.length));
  for (const line of started) assert.match(line, /--security-opt no-new-privileges/, line.trim());
  assert.doesNotMatch(text, /:latest\b/);
});

test('no dump is begun on a disk without room for it', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  // the database is said to take 3 TB
  s.has(3_000_000_000);
  const made = s.run('backup');
  assert.notEqual(made.code, 0, made.text);
  assert.match(made.text, /NO DUMP: the disk has/);
  assert.equal(fs.readdirSync(s.file('daily')).length, 0);
});

test('a database that was lost and is filling again pushes nothing out', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const folder = s.file('daily');
  keep(s, 'daily/kept', '100\n');
  for (const f of ['daily/ancient.dump', 'dumps/ancient.dump']) {
    keep(s, f);
    daysAgo(s.file(f), 20);
  }
  // the update's own health check signs a guest in, so it is never quite empty
  s.has(1);
  s.run('up', 'bbb');
  s.backupLoop(folder);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['ancient.dump', 'kept', 'refused']);
  assert.match(s.read('daily/refused'), /accounts, the last dump held 100/);
  assert.ok(s.dumps().includes('ancient.dump'), s.dumps().join());
  s.has(60);
  s.run('up', 'ccc');
  s.backupLoop(folder);
  assert.ok(!fs.readdirSync(folder).includes('ancient.dump'));
  assert.ok(!s.dumps().includes('ancient.dump'), s.dumps().join());
  assert.equal(s.read('daily/kept'), '60');
});

test('dumps of updates are removed by their age, and not at all while the database is empty', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  for (let i = 0; i < 12; i++) keep(s, `dumps/today-${i}.dump`);
  keep(s, 'dumps/ancient.dump');
  daysAgo(s.file('dumps/ancient.dump'), 20);
  s.has(0);
  s.run('up', 'bbb');
  assert.ok(s.dumps().includes('ancient.dump'), s.dumps().join());
  s.has(20);
  s.run('up', 'ccc');
  assert.ok(!s.dumps().includes('ancient.dump'), s.dumps().join());
  assert.ok(s.dumps().length >= 14, `all the young ones stay: ${s.dumps().join()}`);
});

test('the password is in no command line, and what holds it or the data is for its owner alone', (t) => {
  const s = server(t);
  s.make('no-container'); // so that the database is made too
  s.run('up', 'aaa');
  const password = /password=(\w+)/.exec(s.read('secrets'))[1];
  assert.ok(password.length > 20);
  assert.ok(!s.calls().includes(password), 'in the arguments of a command');
  assert.match(s.calls(), /--name uz3d-db .*--env-file db\.env/);
  assert.match(s.calls(), /--name uz3d-backup .*--env-file db\.env/);
  assert.match(s.read('db.env'), new RegExp(`^PGPASSWORD=${password}$`, 'm'));
  if (process.platform === 'win32') return; // no file modes there
  assert.equal(s.run('backup').code, 0);
  const made = [...fs.readdirSync(s.file('daily')).map((f) => `daily/${f}`), ...s.dumps().map((f) => `dumps/${f}`)];
  for (const f of ['db.env', 'dumps', 'daily', ...made]) assert.equal(fs.statSync(s.file(f)).mode & 0o077, 0, f);
});

test('after a restart of the computer the first dump waits for the database, and not for ever', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  const today = () => fs.readdirSync(s.file('daily')).filter((f) => f.endsWith('.dump'));
  const afresh = (starting) => {
    for (const f of today()) fs.rmSync(path.join(s.file('daily'), f));
    s.starting(starting);
    s.backupLoop(s.file('daily'));
  };
  afresh(3);
  assert.equal(today().length, 1, 'no dump of a database that came up a moment later');
  assert.ok(!fs.existsSync(s.file('daily/refused')), 'and nothing to report');
  // one that never comes is said so, as before
  afresh(100_000);
  assert.deepEqual(today(), []);
  assert.match(s.read('daily/refused'), /does not answer/);
});

test('a count cut short never takes the place of the last one', (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/kept', '20\n');
  // the new count is written but cannot take its place, as when the disk is full
  s.make('no-count');
  s.has(30);
  s.backupLoop(s.file('daily'));
  assert.equal(s.read('daily/kept'), '20');
});

test("an empty or lost database saved by hand is kept aside, and is not the day's dump", (t) => {
  const s = server(t);
  s.run('up', 'aaa');
  keep(s, 'daily/kept', '20\n');
  const files = (folder) => fs.readdirSync(s.file(folder)).filter((f) => f.endsWith('.dump'));
  for (const f of files('daily')) fs.rmSync(path.join(s.file('daily'), f));
  const before = files('dumps').length;
  for (const lost of [0, 9]) {
    s.has(lost);
    const aside = s.run('backup');
    assert.equal(aside.code, 0, aside.text);
    assert.match(aside.text, new RegExp(`${lost} accounts, the last daily dump held 20: saved aside`));
    assert.deepEqual(files('daily'), [], 'the loop still takes its own today');
  }
  assert.ok(files('dumps').length > before, 'and nothing is lost: it is kept aside');
  s.has(20);
  assert.equal(s.run('backup').code, 0);
  assert.equal(files('daily').length, 1);
});
