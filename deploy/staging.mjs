// The test server from this computer. UZ3D_STAGING is its ssh name; the name is never written into the repository.
//   node deploy/staging.mjs up [commit]   send that commit and switch to it (the old one comes back if it fails)
//   node deploy/staging.mjs rollback      the version before
//   node deploy/staging.mjs status|down
//   node deploy/staging.mjs load [seconds] 500 artificial players on the running code, measured there
//   node deploy/staging.mjs backup | drill [dump] | restore <dump>
//   node deploy/staging.mjs assets        send the heavy files (models, sounds, the city)
//   node deploy/staging.mjs cache         check what a cache in front of the site may keep
//   node deploy/staging.mjs iphone        what phones sent from the check page
//   node deploy/staging.mjs tunnel check|on|off    the public way in, off unless turned on (deploy/README.md)
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assetsDir } from '../tools/home.mjs';
import { check } from './cache.mjs';
import { reports } from './iphone.mjs';

const host = process.env.UZ3D_STAGING;
if (!host) throw new Error('set UZ3D_STAGING to the ssh name of the test server');
const repo = path.join(import.meta.dirname, '..');
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
const ssh = (command, from) =>
  new Promise((ok, fail) => {
    const child = spawn('ssh', ['-o', 'BatchMode=yes', host, command], {
      stdio: [from ? 'pipe' : 'ignore', 'inherit', 'inherit'],
    });
    from?.pipe(child.stdin);
    child.on('error', fail);
    // the server has already said why
    child.on('exit', (code) => (code ? process.exit(code) : ok()));
  });
/** Runs a program here and unpacks what it writes over there. */
const send = async (program, args, unpack) => {
  const local = spawn(program, args, { cwd: repo, stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise((ok, fail) =>
    local.on('exit', (code) => (code ? fail(new Error(`${program} failed`)) : ok())),
  );
  await Promise.all([ssh(unpack, local.stdout), done]);
};

/** What a command over there prints. */
const ask = (command) =>
  execFileSync('ssh', ['-o', 'BatchMode=yes', host, command], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const address = () => ask('sh uz3d/server.sh status').match(/http:\/\/\S+/)[0];

const [command, wanted] = process.argv.slice(2);
if (command === 'up') {
  const tag = git('rev-parse', '--short=10', wanted ?? 'HEAD');
  // only committed files go: what runs there can always be found again
  await send('git', ['archive', tag], `mkdir -p uz3d/src/${tag} && tar -x -C uz3d/src/${tag}`);
  // an older commit's script may know nothing of the tunnel: it is closed here, whatever goes up
  await ssh(`docker rm -f -v uz3d-tunnel >/dev/null 2>&1; sh uz3d/src/${tag}/deploy/server.sh up ${tag}`);
} else if (command === 'assets') {
  const root = assetsDir();
  const city = JSON.parse(fs.readFileSync(path.join(root, 'city/manifest.json'), 'utf8')).version;
  const wantedFolders = ['audio', 'cars', 'landmarks', 'materials', 'people', 'plants', 'props'];
  const cityFiles = ['manifest.json', 'overview.json', 'places.json', 'prototype', city].map((f) => `city/${f}`);
  const list = [...wantedFolders, ...cityFiles].filter((f) => fs.existsSync(path.join(root, f)));
  // Into a folder of its own first: the site changes only when everything has arrived.
  // What a failed run left behind goes first: one person publishes at a time, and each try is about 2 GB.
  const upload = `uz3d/incoming-${Date.now()}`;
  const unpack = `rm -rf uz3d/incoming-* && mkdir -p ${upload} && tar -x -C ${upload}`;
  await send('tar', ['-C', root, '-cf', '-', ...list], unpack);
  console.log(`sent ${list.join(', ')}`);
  await ssh(`python3 - uz3d ${upload}`, fs.createReadStream(path.join(import.meta.dirname, 'publish.py')));
  // The game server reads the manifest once, when it starts: left running, it would keep the old streets.
  await ssh('! docker container inspect uz3d-game >/dev/null 2>&1 || docker restart uz3d-game >/dev/null');
} else if (command === 'drill' || command === 'restore') {
  // the name goes into a command line on the server
  if (wanted !== undefined && !/^(daily|dumps)\/[\w.-]+\.dump$/.test(wanted))
    throw new Error('a dump is named as the server names it: daily/<name>.dump or dumps/<name>.dump');
  if (command === 'restore' && !wanted) throw new Error('say which dump to restore');
  const unsafe = process.argv[4] === '--no-safety' ? ' --no-safety' : '';
  await ssh(`sh uz3d/server.sh ${command} ${wanted ?? ''}${unsafe}`);
} else if (command === 'tunnel' && ['check', 'on', 'off'].includes(wanted)) {
  await ssh(`sh uz3d/server.sh tunnel ${wanted}`);
} else if (command === 'iphone') {
  // the rotated files too: whoever fills the live one must not push the others out of sight
  const files = 'cat /reports/check.log; zcat /reports/check-*.log.gz; true';
  const rows = reports(ask(`docker exec uz3d-web sh -c "(${files}) 2>/dev/null"`));
  console.log(rows.length ? rows.join('\n') : `no report yet: open ${address()}/check/ on the phone`);
} else if (command === 'cache') {
  const wrong = await check(address());
  console.log(wrong.length ? wrong.join('\n') : 'cache rules hold');
  process.exit(wrong.length ? 1 : 0);
} else if (['rollback', 'status', 'down', 'backup'].includes(command)) {
  await ssh(`sh uz3d/server.sh ${command}`);
} else if (command === 'load') {
  const seconds = Number(wanted ?? 600);
  if (!Number.isInteger(seconds) || seconds < 1) throw new Error('load takes a whole number of seconds');
  await ssh(`sh uz3d/server.sh load ${seconds}`);
} else {
  console.error(
    'use: node deploy/staging.mjs up [commit] | rollback | status | down | load [seconds] | backup | drill [dump] | restore <dump> [--no-safety] | assets | cache | tunnel check|on|off | iphone',
  );
  process.exit(2);
}
