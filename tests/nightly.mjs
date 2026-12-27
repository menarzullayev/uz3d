// Every check there is, one after another, and one page that says how it went: tests/out/nightly/report.md.
//   node tests/nightly.mjs                       on this computer; the phone part needs the phone on the cable
//   node tests/nightly.mjs --skip=phone --players=250 --seconds=300
// With UZ3D_STAGING set the long load runs on the test server. Exit 1 when anything failed.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { read } from '../tools/phone/history.mjs';

const root = path.join(import.meta.dirname, '..');

/** Runs the steps in order; one that fails does not stop the rest. */
export function run(steps) {
  return steps.map(({ name, command, skip, check }) => {
    if (skip) return { name, result: 'SKIPPED', minutes: 0, said: skip };
    const begun = Date.now();
    let ok;
    let said;
    if (check) ({ ok, said } = check());
    else {
      // pnpm is a .cmd file on Windows and needs the shell there
      const shell = process.platform === 'win32' && command[0] === 'pnpm';
      const r = spawnSync(command[0], command.slice(1), {
        cwd: root,
        shell,
        encoding: 'utf8',
        maxBuffer: 64e6,
        timeout: 3 * 3_600_000,
      });
      ok = r.status === 0;
      said = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}`.trim().split('\n').slice(-12).join('\n');
    }
    return { name, result: ok ? 'PASSED' : 'FAILED', minutes: (Date.now() - begun) / 60_000, said };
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

/** The packed size of the built scripts, and the newest download the phone reported for each kind of run. */
export function sizes(dist, history, budget) {
  const over = [];
  const lines = [];
  const say = (line, too) => {
    lines.push(line);
    if (too) over.push(line);
  };
  const packed = fs
    .readdirSync(dist, { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .reduce((sum, f) => sum + zlib.gzipSync(fs.readFileSync(path.join(dist, f))).length, 0);
  const kb = Math.round(packed / 1000);
  say(`scripts, packed: ${kb} KB of ${budget.scriptKB}`, kb > budget.scriptKB);
  for (const [query, limit] of Object.entries(budget.downloadMB)) {
    const last = history.findLast((r) => r.query === query);
    const name = query || 'flight';
    if (last) say(`${name}: ${last.downloadMB} MB of ${limit}`, last.downloadMB > limit);
    else say(`${name}: never measured`);
  }
  return { over, text: lines.join('\n') };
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
  const results = run([
    { name: 'check', command: ['pnpm', 'check'], skip: skip.includes('check') && 'asked to skip' },
    {
      name: 'browser',
      command: ['pnpm', '--filter', '@uz3d/tests', 'smoke'],
      skip: skip.includes('browser') && 'asked to skip',
    },
    {
      name: staging ? '500 players on the test server' : `${players} players here`,
      command: staging
        ? ['node', 'deploy/staging.mjs', 'load', seconds]
        : ['node', 'tools/load/load.mjs', '--players', players, '--seconds', seconds],
      skip: skip.includes('load') && 'asked to skip',
    },
    // every line each night, not once a week
    { name: 'phone', command: ['node', 'tools/phone/bench.mjs', '--weekly', '--days=0.5'], skip: phone },
    {
      // after the phone: its downloads of tonight are what is judged
      name: 'sizes',
      check: () => {
        const { over, text } = sizes(
          path.join(root, 'apps/web/dist'),
          read(path.join(root, 'tools/phone/history.csv')),
          budget,
        );
        return { ok: !over.length, said: text };
      },
      skip: skip.includes('check') && 'the client was not built',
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
