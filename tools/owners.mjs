// Checks that a branch changed only the paths of its own team (OWNERS.json).
//   node tools/owners.mjs [base] [branch]      node tools/owners.mjs --self-test
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const map = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../OWNERS.json'), 'utf8'));
export function ownerOf(file) {
  let best = ['core', -1];
  for (const [team, list] of Object.entries(map.teams))
    for (const p of list) if (file.startsWith(p) && p.length > best[1]) best = [team, p.length];
  return best[0];
}
/** A folder ends with a slash, everything else is one file. */
const open = (f) => map.everyone.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p));
/** Files the team may not touch. */
export const foreign = (team, files) => (team === 'core' ? [] : files.filter((f) => !open(f) && ownerOf(f) !== team));

if (process.argv[2] === '--self-test') {
  const same = (a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
  };
  same(
    [
      'apps/game/src/net.ts',
      'apps/game/src/traffic/a.ts',
      'package.json',
      'packages/core/src/tile.ts',
      'packages/core/src/physics.ts',
      'tools/phone/run.mjs',
      'assets/registry/bus-man.json',
      'apps/web/garage.html',
      'apps/web/src/garage.ts',
      'apps/web/src/main.ts',
      'apps/game/test/traffic/a.test.ts',
      'apps/game/test/server.test.ts',
    ].map(ownerOf),
    ['srv', 'car', 'core', 'core', 'car', 'qa', 'car', 'car', 'car', 'core', 'car', 'srv'],
  );
  same(foreign('map', ['pipeline/city/a.py', 'pnpm-lock.yaml', 'db/x.sql', 'README.md']), ['db/x.sql', 'README.md']);
  same(foreign('core', ['db/x.sql']), []);
  same(foreign('map', ['pnpm-lock.yaml.x', 'apps/web/package.json5']), ['pnpm-lock.yaml.x', 'apps/web/package.json5']);
  // texts are everybody's, the code around them is not
  same(foreign('play', ['packages/i18n/src/messages/uz.ts', 'packages/i18n/src/index.ts']), [
    'packages/i18n/src/index.ts',
  ]);
  console.log('owners self-test: ok');
} else {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  const base = process.argv[2] ?? 'origin/main';
  const branch = process.argv[3] ?? process.env.GITHUB_HEAD_REF ?? git('branch', '--show-current');
  const team = branch.split('/')[0];
  if (!map.teams[team]) {
    console.error(`branch "${branch}" must start with a team: ${Object.keys(map.teams).join(', ')}`);
    process.exit(1);
  }
  const bad = foreign(team, git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean));
  for (const f of bad) console.error(`${f} belongs to ${ownerOf(f)}`);
  console.log(`owners: ${team}, ${bad.length} foreign files`);
  process.exit(bad.length ? 1 : 0);
}
