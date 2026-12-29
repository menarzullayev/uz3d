// The test server from this computer. UZ3D_STAGING is its ssh name; the name is never written into the repository.
//   node deploy/staging.mjs up [commit]   send that commit and switch to it (the old one comes back if it fails)
//   node deploy/staging.mjs rollback      the version before
//   node deploy/staging.mjs status|down
//   node deploy/staging.mjs load [seconds] 500 artificial players on the running code, measured there
//   node deploy/staging.mjs backup | drill [dump] | restore <dump>
//   node deploy/staging.mjs assets        send the heavy files (models, sounds, the city, its road graph when it differs)
//   node deploy/staging.mjs cache         check what a cache in front of the site may keep
//   node deploy/staging.mjs iphone        what phones sent from the check page
//   node deploy/staging.mjs faults        what went wrong on players' devices, the most frequent first
//   node deploy/staging.mjs daily         the daily figures; the last line is GOOD, or what is not
//   node deploy/staging.mjs now           who is in the city, the cars, the tick, the faults of the last ten minutes
//   node deploy/staging.mjs reports [page] [dir]  what testers wrote, the worst first, 50 to a page; pictures into dir
//   node deploy/staging.mjs reports close <number> <why>
//   node deploy/staging.mjs tunnel check|on|off    the public way in, off unless turned on (deploy/README.md)
//   node deploy/staging.mjs tunnel key <credentials.json> <https://address>  send the tunnel's key and the address
//   node deploy/staging.mjs adults on|off          whether only adults are let into the city
//   node deploy/staging.mjs traffic <cars>         how many cars drive in the city
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assetsDir } from '../tools/home.mjs';
import { check } from './cache.mjs';
import { QUERY as DAY, format as formatDay, verdict } from './daily.mjs';
import { closing, format, formatPage, QUERY, reportsQuery } from './faults.mjs';
import { reports } from './iphone.mjs';
import { packModels } from './precompress.mjs';
import { roadsToSend } from './roads.mjs';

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
const ask = (command, input) =>
  execFileSync('ssh', ['-o', 'BatchMode=yes', host, command], { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 });
const address = () => ask('sh uz3d/server.sh status').match(/http:\/\/\S+/)[0];

const [command, wanted] = process.argv.slice(2);
if (command === 'up') {
  const tag = git('rev-parse', '--short=10', wanted ?? 'HEAD');
  // only committed files go: what runs there can always be found again
  await send('git', ['archive', tag], `mkdir -p uz3d/src/${tag} && tar -x -C uz3d/src/${tag}`);
  // an older commit's script may know nothing of the tunnel: it is closed here, whatever goes up
  await ssh(`docker rm -f -v uz3d-tunnel >/dev/null && sh uz3d/src/${tag}/deploy/server.sh up ${tag}`);
} else if (command === 'assets') {
  const root = assetsDir();
  const city = JSON.parse(fs.readFileSync(path.join(root, 'city/manifest.json'), 'utf8')).version;
  const wantedFolders = ['audio', 'cars', 'landmarks', 'materials', 'people', 'plants', 'props'];
  // every list beside the city's folder (the manifest, the whole-city map, the places), so that a new one is not missed
  const lists = fs.readdirSync(path.join(root, 'city')).filter((f) => f.endsWith('.json'));
  const cityFiles = [...lists, 'prototype', city].map((f) => `city/${f}`);
  const theirs = execFileSync(
    'ssh',
    ['-o', 'BatchMode=yes', host, 'cd uz3d/aktivlar 2>/dev/null && sha256sum build/city/roads.* 2>/dev/null || true'],
    { encoding: 'utf8' },
  );
  const list = [
    ...[...wantedFolders, ...cityFiles].filter((f) => fs.existsSync(path.join(root, f))),
    ...roadsToSend(root, theirs),
  ];
  // Into a folder of its own first: the site changes only when everything has arrived. receive.sh holds one lock from
  // the first byte to the switched manifest.
  const receive = fs.readFileSync(path.join(import.meta.dirname, 'receive.sh'), 'utf8');
  const upload = `uz3d/incoming-${Date.now()}`;
  console.log('packing the models with brotli (a few minutes)');
  const br = fs.mkdtempSync(path.join(os.tmpdir(), 'uz3d-br-'));
  const files = ['-C', root, ...list, '-C', br, ...packModels(root, br), '-C', import.meta.dirname, 'publish.py'];
  try {
    await send('tar', ['-cf', '-', ...files], `sh -c '${receive}' receive uz3d ${upload}`);
  } finally {
    fs.rmSync(br, { recursive: true, force: true });
  }
  console.log(`sent ${list.join(', ')}`);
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
} else if (command === 'tunnel' && wanted === 'key') {
  const [file, site] = process.argv.slice(4);
  // the address goes into a command line on the server
  if (!/^https:\/\/[a-z0-9.-]+$/.test(site ?? '')) throw new Error('use: tunnel key <credentials.json> https://<name>');
  const key = fs.readFileSync(file, 'utf8');
  // nothing of the file is printed, a parser's complaint neither: it would quote it
  let found;
  try {
    found = JSON.parse(key);
  } catch {
    found = {};
  }
  if (!found?.TunnelID || !found.TunnelSecret) throw new Error("that is not a tunnel's credentials file");
  process.stdout.write(ask(`sh uz3d/server.sh tunnel key ${site}`, key));
} else if (command === 'traffic' && /^\d{1,4}$/.test(wanted ?? '')) {
  await ssh(`sh uz3d/server.sh traffic ${wanted}`);
} else if (command === 'adults' && ['on', 'off'].includes(wanted)) {
  await ssh(`sh uz3d/server.sh adults ${wanted}`);
} else if (command === 'iphone') {
  // the rotated files too: whoever fills the live one must not push the others out of sight
  const files = 'cat /reports/check.log; zcat /reports/check-*.log.gz; true';
  const rows = reports(ask(`docker exec uz3d-web sh -c "(${files}) 2>/dev/null"`));
  console.log(rows.length ? rows.join('\n') : `no report yet: open ${address()}/check/ on the phone`);
} else if (command === 'faults') {
  const faults = JSON.parse(ask('docker exec -i uz3d-db psql -U postgres -d uz3d -At -v ON_ERROR_STOP=1', QUERY));
  const mapOf = (file) => {
    try {
      return ask(`docker exec uz3d-web cat /srv/code/${file}.map 2>/dev/null`);
    } catch {
      return undefined; // a build that is not the one running now
    }
  };
  console.log(faults.length ? format(faults, mapOf) : 'no fault was reported');
} else if (command === 'reports' && wanted === 'close') {
  const [number, ...why] = process.argv.slice(4);
  const closed = ask(
    'docker exec -i uz3d-db psql -U postgres -d uz3d -At -v ON_ERROR_STOP=1',
    closing(number, why.join(' ')),
  );
  console.log(closed.trim() === '1' ? `closed #${number}` : `no open report has the number ${number}`);
} else if (command === 'reports') {
  const asked = /^[1-9]\d{0,3}$/.test(wanted ?? '');
  const page = asked ? Number(wanted) : 1;
  const all = JSON.parse(
    ask('docker exec -i uz3d-db psql -U postgres -d uz3d -At -v ON_ERROR_STOP=1', reportsQuery(page)),
  );
  // outside the repository: a picture is a tester's
  const folder = path.resolve((asked ? process.argv[4] : wanted) ?? path.join(os.tmpdir(), 'uz3d-reports'));
  fs.mkdirSync(folder, { recursive: true });
  const save = (name, bytes) => {
    const file = path.join(folder, path.basename(name));
    fs.writeFileSync(file, bytes);
    return file;
  };
  console.log(formatPage(all, page, save));
} else if (command === 'daily') {
  const day = JSON.parse(ask('docker exec -i uz3d-db psql -U postgres -d uz3d -At -v ON_ERROR_STOP=1', DAY));
  console.log(formatDay(day));
  const server = ask('sh uz3d/server.sh wrong').split('\n').filter(Boolean);
  console.log(verdict(server, day));
} else if (command === 'cache') {
  const wrong = await check(address());
  console.log(wrong.length ? wrong.join('\n') : 'cache rules hold');
  process.exit(wrong.length ? 1 : 0);
} else if (['rollback', 'status', 'down', 'backup', 'now'].includes(command)) {
  await ssh(`sh uz3d/server.sh ${command}`);
} else if (command === 'load') {
  const seconds = Number(wanted ?? 600);
  if (!Number.isInteger(seconds) || seconds < 1) throw new Error('load takes a whole number of seconds');
  await ssh(`sh uz3d/server.sh load ${seconds}`);
} else {
  console.error(
    'use: node deploy/staging.mjs up [commit] | rollback | status | down | load [seconds] | backup | drill [dump] | restore <dump> [--no-safety] | assets | cache | tunnel check|on|off|key | adults on|off | traffic <cars> | now | iphone | faults | reports [dir] | daily',
  );
  process.exit(2);
}
