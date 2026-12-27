// Every check there is, one after another, and one page that says how it went: tests/out/nightly/report.md.
//   node tests/nightly.mjs                       on this computer; the phone part needs the phone on the cable
//   node tests/nightly.mjs --skip=phone --players=250 --seconds=300
// With UZ3D_STAGING set the long load runs on the test server. Exit 1 when anything failed.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { assetsDir } from '../tools/home.mjs';
import { read } from '../tools/phone/history.mjs';

const root = path.join(import.meta.dirname, '..');

/** Runs one program and says whether it passed, with its last words. */
function call(command, env) {
  // pnpm is a .cmd file on Windows and needs the shell there
  const shell = process.platform === 'win32' && command[0] === 'pnpm';
  const r = spawnSync(command[0], command.slice(1), {
    cwd: root,
    env: env && { ...process.env, ...env },
    shell,
    encoding: 'utf8',
    maxBuffer: 64e6,
    timeout: 3 * 3_600_000,
  });
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}`.trim().split('\n').slice(-12).join('\n');
  return { ok: r.status === 0, said };
}

/** Runs the steps in order; one that fails does not stop the rest. */
export function run(steps) {
  return steps.map(({ name, command, commands, env, skip, check }) => {
    if (skip) return { name, result: 'SKIPPED', minutes: 0, said: skip };
    const begun = Date.now();
    let outcome;
    try {
      const all = check ? [check()] : (commands ?? [command]).map((c) => call(c, env));
      outcome = { ok: all.every((o) => o.ok), said: all.map((o) => o.said).join('\n') };
    } catch (e) {
      // a check that cannot even look (no build, no history) has not passed
      outcome = { ok: false, said: e.message };
    }
    return {
      name,
      result: outcome.ok ? 'PASSED' : 'FAILED',
      minutes: (Date.now() - begun) / 60_000,
      said: outcome.said,
    };
  });
}

export function page(results, { commit, date }) {
  const skipped = results.filter((r) => r.result === 'SKIPPED').length;
  const verdict = results.some((r) => r.result === 'FAILED') ? 'FAILED' : 'PASSED';
  return [
    `# Night of ${date}, ${commit}: ${verdict}${skipped ? `, ${skipped} skipped` : ''}`,
    '',
    '| step | result | minutes |',
    '|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.result} | ${r.minutes.toFixed(1)} |`),
    '',
    ...results.map((r) => `## ${r.name}\n\n\`\`\`text\n${r.said}\n\`\`\`\n`),
  ].join('\n');
}

/** The packed size of every built script and binary against the budget, in KB. */
export function scripts(dist, budget) {
  const packed = fs
    .readdirSync(dist, { recursive: true })
    .filter((f) => /\.(js|wasm)$/.test(f))
    .reduce((sum, f) => sum + zlib.gzipSync(fs.readFileSync(path.join(dist, f))).length, 0);
  const kb = Math.round(packed / 1000);
  return { ok: kb <= budget, said: `scripts, packed: ${kb} KB of ${budget}` };
}

/** What the phone downloaded in the measurements made since `since`; a kind that was not measured has not passed. */
export function downloads(history, budget, since) {
  let ok = true;
  const lines = Object.entries(budget).map(([query, limit]) => {
    const last = history.findLast((r) => r.query === query && Date.parse(r.date) >= since);
    ok &&= !!last && last.downloadMB <= limit;
    return `${query || 'flight'}: ${last ? `${last.downloadMB} MB of ${limit}` : 'not measured tonight'}`;
  });
  return { ok, said: lines.join('\n') };
}

if (process.argv[1] === import.meta.filename) {
  const arg = (name, fallback) =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const skip = arg('skip', '').split(',');
  const seconds = arg('seconds', '600');
  const players = arg('players', '500');
  const staging = process.env.UZ3D_STAGING;
  const connected = () => {
    try {
      return /\tdevice$/m.test(execFileSync('adb', ['devices'], { encoding: 'utf8', timeout: 30_000 }));
    } catch {
      return false;
    }
  };
  const phone = skip.includes('phone') ? 'asked to skip' : connected() ? undefined : 'no phone is connected';
  const budget = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'budget.json'), 'utf8'));
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const dist = path.join(root, 'apps/web/dist');
  // a build left from another day must not be judged as tonight's
  if (!skip.includes('check')) fs.rmSync(dist, { recursive: true, force: true });
  const unless = (part) => skip.includes(part) && 'asked to skip';
  const since = Date.now();
  const assets = assetsDir();
  const city = fs.existsSync(path.join(assets, 'city/manifest.json'));
  const results = run([
    { name: 'check', command: ['pnpm', 'check'], skip: unless('check') },
    // what the pull request checks run besides `pnpm check`
    {
      name: 'tools',
      commands: [
        [python, 'tools/vaqt.py', '--sinov'],
        [python, 'tools/gpu.py', '--sinov'],
        ['node', 'tools/owners.mjs', '--self-test'],
        ['node', 'tools/secrets.mjs', '--self-test'],
        [
          'node',
          '--test',
          'tools/phone/history.test.mjs',
          'deploy/server.test.mjs',
          'deploy/publish.test.mjs',
          'deploy/iphone.test.mjs',
          'deploy/faults.test.mjs',
        ],
        ['node', '--test', 'tools/load/soak-report.test.mjs'],
        [python, 'db/generate.py', '--check'],
        ['bash', 'db/test.sh'],
      ],
      skip: unless('tools'),
    },
    { name: 'dependencies', command: ['pnpm', 'audit', '--prod'], skip: unless('dependencies') },
    { name: 'browser', command: ['pnpm', '--filter', '@uz3d/tests', 'smoke'], skip: unless('browser') },
    // the sample does not show what a new city, or a new form of it, does to the page
    {
      name: 'browser on the shared city',
      command: ['node', '--test', '--test-reporter=spec', 'tests/smoke/smoke.test.ts'],
      env: { UZ3D_ASSETS: assets, UZ3D_WORLD: 'tiles' },
      skip: unless('browser') || (!city && 'no shared city here'),
    },
    {
      name: staging ? '500 players on the test server' : `${players} players here`,
      command: staging
        ? ['node', 'deploy/staging.mjs', 'load', seconds]
        : ['node', 'tools/load/load.mjs', '--players', players, '--seconds', seconds],
      skip: unless('load'),
    },
    // the newest backup is restored for real, into a database that is thrown away
    {
      name: 'restore drill',
      command: ['node', 'deploy/staging.mjs', 'drill'],
      skip: unless('drill') || (!staging && 'no test server'),
    },
    // every line each night, not once a week
    { name: 'phone', command: ['node', 'tools/phone/bench.mjs', '--weekly', '--days=0'], skip: phone },
    // what a cache may keep, on the running test server
    {
      name: 'cache rules',
      command: ['node', 'deploy/staging.mjs', 'cache'],
      skip: unless('cache') || (!staging && 'no test server'),
    },
    { name: 'script size', check: () => scripts(dist, budget.scriptKB), skip: skip.includes('check') && 'not built' },
    {
      name: 'downloads',
      check: () => downloads(read(path.join(root, 'tools/phone/history.csv')), budget.downloadMB, since),
      skip: phone && 'measured by the phone, which did not run',
    },
  ]);
  const git = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const text = page(results, { commit: git, date: new Date().toISOString().slice(0, 10) });
  const out = path.join(import.meta.dirname, 'out/nightly');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'report.md'), text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
  process.exitCode = results.some((r) => r.result === 'FAILED') ? 1 : 0;
}
